import crypto from 'crypto'
import type { OddsPoint } from './types'

// ─── Shared Kalshi infrastructure ───────────────────────────────────────────
// RSA-PSS request signing, a bounded-retry signed fetch, a concurrency-limited
// fan-out, and the odds-history candlesticks reader. Shared by the Senate and
// House data layers (lib/senate.ts, lib/house.ts).

const BASE_URL = process.env.KALSHI_BASE_URL || 'https://api.elections.kalshi.com/trade-api/v2'
const KEY_ID = process.env.KALSHI_KEY_ID || ''
const PRIVATE_KEY_PEM = (process.env.KALSHI_PRIVATE_KEY || '').replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim()

// ─── Signing ──────────────────────────────────────────────────────────────────

function sign(method: string, path: string, timestampMs: string): string {
  const message = timestampMs + method.toUpperCase() + path
  const key = crypto.createPrivateKey({ key: PRIVATE_KEY_PEM, format: 'pem' })
  return crypto.sign('sha256', Buffer.from(message), {
    key,
    padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
    saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
  }).toString('base64')
}

// ─── HTTP ─────────────────────────────────────────────────────────────────────

type FetchOpts = { method?: string; revalidate?: number }

// Transient statuses worth retrying: rate-limit, request timeout, and 5xx.
const isRetryable = (status: number) =>
  status === 429 || status === 408 || (status >= 500 && status <= 599)

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

// Full-jitter exponential backoff: ~150–300, ~300–600, ~600–1200 ms by attempt.
function backoffMs(attempt: number): number {
  const cap = 300 * 2 ** (attempt - 1)
  return Math.round(cap / 2 + Math.random() * (cap / 2))
}

// A signed Kalshi request with bounded retries. By default we use `no-store`
// so a retry genuinely re-hits Kalshi (rather than replaying a cached 429);
// callers that want Next's data cache pass `revalidate`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function kalshiFetch(path: string, opts: FetchOpts = {}): Promise<any> {
  const { method = 'GET', revalidate } = opts
  const pathForSig = '/trade-api/v2' + path.split('?')[0]
  const url = `${BASE_URL}${path}`
  const maxAttempts = 4

  for (let attempt = 1; ; attempt++) {
    // Signature must be re-derived each attempt — the timestamp is signed.
    const timestampMs = Date.now().toString()
    const signature = sign(method, pathForSig, timestampMs)

    let res: Response
    try {
      res = await fetch(url, {
        method,
        headers: {
          'KALSHI-ACCESS-KEY': KEY_ID,
          'KALSHI-ACCESS-TIMESTAMP': timestampMs,
          'KALSHI-ACCESS-SIGNATURE': signature,
          'Content-Type': 'application/json',
        },
        ...(revalidate != null
          ? { next: { revalidate } }
          : { cache: 'no-store' as RequestCache }),
      })
    } catch (err) {
      // Network/DNS error — retry a few times before giving up.
      if (attempt >= maxAttempts) throw err
      await sleep(backoffMs(attempt))
      continue
    }

    if (res.ok) return res.json()

    if (isRetryable(res.status) && attempt < maxAttempts) {
      const retryAfter = Number(res.headers.get('retry-after'))
      const wait = Number.isFinite(retryAfter) && retryAfter > 0
        ? retryAfter * 1000
        : backoffMs(attempt)
      await sleep(wait)
      continue
    }

    const body = await res.text().catch(() => '<unreadable>')
    throw new Error(`Kalshi ${res.status} ${res.statusText}: ${body}`)
  }
}

// Bounded-concurrency Promise.allSettled: runs `fn` over `items` with at most
// `limit` requests in flight, so a fan-out doesn't burst past Kalshi's rate
// limit. Never rejects; mirrors the allSettled result shape.
export async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length)
  let cursor = 0
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i]) }
      } catch (reason) {
        results[i] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  )
  return results
}

// ─── Shared market shape ────────────────────────────────────────────────────

export type KalshiMarket = {
  ticker: string
  event_ticker: string
  series_ticker?: string
  title: string
  rules_primary?: string
  yes_sub_title?: string
  no_sub_title?: string
  yes_bid_dollars?: string
  yes_ask_dollars?: string
  last_price_dollars?: string
  status: string
}

// ─── Odds history ─────────────────────────────────────────────────────────────

type Candlestick = {
  end_period_ts: number // Unix SECONDS
  price?: { close_dollars?: string; mean_dollars?: string }
  yes_bid?: { close_dollars?: string }
  yes_ask?: { close_dollars?: string }
}

/** Implied Yes (Dem) probability for a candle, as 0-100, or null if no data. */
function candleYesPct(c: Candlestick): number | null {
  const close = parseFloat(c.price?.close_dollars ?? '')
  if (!isNaN(close) && close > 0) return close * 100

  // Fall back to bid/ask midpoint when there were no trades that period.
  const bid = parseFloat(c.yes_bid?.close_dollars ?? '')
  const ask = parseFloat(c.yes_ask?.close_dollars ?? '')
  if (!isNaN(bid) && !isNaN(ask)) return ((bid + ask) / 2) * 100
  if (!isNaN(bid)) return bid * 100

  const mean = parseFloat(c.price?.mean_dollars ?? '')
  if (!isNaN(mean) && mean > 0) return mean * 100

  return null
}

// `demTicker` is the actual Dem market ticker (e.g. SENATEGA-26-D,
// KXHOUSERACE-CA47-26-D, or KXHOUSENC11-26-DEM). `seriesTicker` is the market's
// REAL series (SENATEGA / KXHOUSERACE / HOUSEME2) — it can't always be derived
// by slicing, since the systematic House series isn't a per-race series.
export async function getOddsHistory(
  demTicker: string,
  seriesTicker: string,
  days: number,
): Promise<OddsPoint[]> {
  const end = Math.floor(Date.now() / 1000)
  const start = end - days * 86400

  const path =
    `/series/${seriesTicker}/markets/${demTicker}/candlesticks` +
    `?start_ts=${start}&end_ts=${end}&period_interval=1440`

  const data = await kalshiFetch(path, { revalidate: 900 })
  const candlesticks: Candlestick[] = data?.candlesticks ?? []

  return candlesticks
    .map(c => {
      const demPct = candleYesPct(c)
      if (demPct === null) return null
      const dem = Math.round(demPct * 10) / 10
      return {
        date: new Date(c.end_period_ts * 1000).toISOString().split('T')[0],
        dem_price: dem,
        rep_price: Math.round((100 - dem) * 10) / 10,
      }
    })
    .filter((p): p is OddsPoint => p !== null)
}
