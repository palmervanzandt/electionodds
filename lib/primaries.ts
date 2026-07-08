import { kalshiFetch, mapPool, type KalshiMarket } from './kalshi'
import type { Chamber, Primary, PrimaryCandidate, PrimaryParty, PrimariesData } from './types'

type KalshiSeries = { ticker: string; title?: string; category?: string }

// ─── Price helper (matches the general-election logic) ──────────────────────
// Kalshi's displayed price is the last trade; fall back to the bid/ask mid for
// untraded markets. Returns 0-100, or null.
function price(m: KalshiMarket): number | null {
  const bid = m.yes_bid_dollars != null ? parseFloat(m.yes_bid_dollars) : null
  const ask = m.yes_ask_dollars != null ? parseFloat(m.yes_ask_dollars) : null
  const last = m.last_price_dollars != null ? parseFloat(m.last_price_dollars) : null
  let px: number | null = null
  if (last != null && last > 0) px = last
  else if (bid != null && ask != null) px = (bid + ask) / 2
  else if (bid != null) px = bid
  else if (ask != null) px = ask
  return px != null ? Math.round(px * 1000) / 10 : null
}

function kalshiMarketUrl(series: string, event: string): string {
  return `https://kalshi.com/markets/${series.toLowerCase()}/${event.toLowerCase()}`
}

const PARTY_LABEL: Record<PrimaryParty, string> = {
  dem: 'Democratic primary',
  rep: 'Republican primary',
  other: 'Top-two primary',
}

// ─── Discovery (one cached series scan, like the general-election layer) ─────
type Discovery = { house: string[]; senate: string[] }
let discoveryCache: { data: Discovery; ts: number } | null = null
const DISCOVERY_TTL_MS = 6 * 3_600_000

async function fetchCategorySeries(category: string): Promise<KalshiSeries[]> {
  let all: KalshiSeries[] = []
  let cursor = ''
  for (let i = 0; i < 12; i++) {
    const data = await kalshiFetch(`/series?category=${category}&limit=1000${cursor ? `&cursor=${cursor}` : ''}`)
    const series: KalshiSeries[] = data?.series ?? []
    all = all.concat(series)
    cursor = data?.cursor
    if (!cursor || series.length === 0) break
  }
  return all
}

// Per-chamber series classification (see Phase-1 discovery):
//  House  — state rollups KX{ST}PRIMARY, plus marquee KX{ST}{N}{D|R} and
//           KX{ST}{N}PRIMARY (top-two).
//  Senate — nominee series KXSENATE{ST}{S?}{D|R}, plus the LA round series.
const RE_HOUSE_ROLLUP = /^KX([A-Z]{2})PRIMARY$/
const RE_HOUSE_MARQUEE_PARTY = /^KX([A-Z]{2})(\d{1,2})([DR])$/
const RE_HOUSE_MARQUEE_TOPTWO = /^KX([A-Z]{2})(\d{1,2})PRIMARY$/
const RE_SENATE_NOMINEE = /^KXSENATE([A-Z]{2})S?([DR])$/
const SENATE_ROUND_SERIES = new Set(['KXLARSENR1'])

function classify(ticker: string): Chamber | null {
  const t = ticker.toUpperCase()
  if (RE_HOUSE_ROLLUP.test(t) || RE_HOUSE_MARQUEE_PARTY.test(t) || RE_HOUSE_MARQUEE_TOPTWO.test(t)) return 'house'
  if (RE_SENATE_NOMINEE.test(t) || SENATE_ROUND_SERIES.has(t)) return 'senate'
  return null
}

async function discover(): Promise<Discovery> {
  if (discoveryCache && Date.now() - discoveryCache.ts < DISCOVERY_TTL_MS) return discoveryCache.data
  const [elections, politics] = await Promise.all([
    fetchCategorySeries('Elections'),
    fetchCategorySeries('Politics').catch(() => [] as KalshiSeries[]),
  ])
  const seen = new Set<string>()
  const house: string[] = []
  const senate: string[] = []
  for (const s of [...elections, ...politics]) {
    if (seen.has(s.ticker)) continue
    seen.add(s.ticker)
    const c = classify(s.ticker)
    if (c === 'house') house.push(s.ticker)
    else if (c === 'senate') senate.push(s.ticker)
  }
  const data = { house, senate }
  console.log(`[kalshi] primary discovery: house series=${house.length}, senate series=${senate.length}`)
  discoveryCache = { data, ts: Date.now() }
  return data
}

// ─── Event → Primary assembly ───────────────────────────────────────────────

// Keep only 2026-cycle events (exclude 2028 etc.). Event tickers carry the year:
// "...-26", "...-26MAY16", "KXTXPRIMARY-35R26". 2028 events read "...-28".
function is2026(eventTicker: string): boolean {
  if (/-28(\D|$)/.test(eventTicker)) return false
  return /26/.test(eventTicker)
}

function buildPrimary(
  markets: KalshiMarket[],
  party: PrimaryParty,
  label: string,
  seriesTicker: string,
  eventTicker: string,
): Primary | null {
  const cands: PrimaryCandidate[] = []
  for (const m of markets) {
    const name = m.yes_sub_title?.trim()
    const raw = price(m)
    if (!name || raw == null) continue
    cands.push({ name, rawPrice: raw, price: 0, ticker: m.ticker })
  }
  if (cands.length < 2) return null // need a real multi-candidate contest

  // Generalized normalization: each candidate ÷ sum of all candidates.
  const sum = cands.reduce((a, c) => a + c.rawPrice, 0) || 1
  for (const c of cands) c.price = Math.round((c.rawPrice / sum) * 1000) / 10
  cands.sort((a, b) => b.price - a.price)

  // Settled when no candidate market is still open for trading.
  const settled = markets.every(m => m.status !== 'active' && m.status !== 'initialized')
  if (settled && cands[0]) cands[0].winner = true

  return {
    party,
    label,
    status: settled ? 'settled' : 'active',
    seriesTicker,
    eventTicker,
    kalshi_url: kalshiMarketUrl(seriesTicker, eventTicker),
    candidates: cands,
  }
}

function groupByEvent(markets: KalshiMarket[]): Map<string, KalshiMarket[]> {
  const byEvent = new Map<string, KalshiMarket[]>()
  for (const m of markets) {
    const arr = byEvent.get(m.event_ticker) ?? []
    arr.push(m)
    byEvent.set(m.event_ticker, arr)
  }
  return byEvent
}

// District code in the general-election convention: "CA-47" / "WY-AL".
function houseKey(state: string, ddRaw: string): string {
  const n = parseInt(ddRaw, 10)
  return Number.isNaN(n) || n === 0 ? `${state}-AL` : `${state}-${n}`
}

// Parse one discovered series' markets into [raceKey, Primary] entries.
function parseSeries(seriesTicker: string, markets: KalshiMarket[]): Array<[string, Primary]> {
  const t = seriesTicker.toUpperCase()
  const out: Array<[string, Primary]> = []
  const byEvent = groupByEvent(markets)

  // House state rollup — many district events per series.
  const rollup = t.match(RE_HOUSE_ROLLUP)
  if (rollup) {
    const st = rollup[1]
    for (const [evt, ms] of byEvent) {
      if (!is2026(evt)) continue
      // event suffix after the series prefix: "-37R26", "-35D26", "-48FIRST26"
      const m = evt.slice(seriesTicker.length).match(/-(\d{1,2})(D|R|FIRST)/i)
      if (!m) continue // skip non-district events (e.g. AK date-coded all-party handled below)
      const party: PrimaryParty = /first/i.test(m[2]) ? 'other' : m[2].toUpperCase() === 'D' ? 'dem' : 'rep'
      const label = party === 'other' ? 'Top-two primary' : PARTY_LABEL[party]
      const p = buildPrimary(ms, party, label, seriesTicker, evt)
      if (p) out.push([houseKey(st, m[1]), p])
    }
    // Alaska all-party (top-four) at-large rollup has date-coded events, no district digits.
    if (st === 'AK') {
      for (const [evt, ms] of byEvent) {
        if (!is2026(evt) || /-(\d{1,2})(D|R|FIRST)/i.test(evt.slice(seriesTicker.length))) continue
        const p = buildPrimary(ms, 'other', 'Top-four primary', seriesTicker, evt)
        if (p) out.push(['AK-AL', p])
      }
    }
    return out
  }

  // House marquee — single race per series.
  const mq = t.match(RE_HOUSE_MARQUEE_PARTY)
  if (mq) {
    const [, st, n, pp] = mq
    const party: PrimaryParty = pp === 'D' ? 'dem' : 'rep'
    for (const [evt, ms] of byEvent) {
      if (!is2026(evt)) continue
      const p = buildPrimary(ms, party, PARTY_LABEL[party], seriesTicker, evt)
      if (p) out.push([houseKey(st, n), p])
    }
    return out
  }
  const mt = t.match(RE_HOUSE_MARQUEE_TOPTWO)
  if (mt) {
    const [, st, n] = mt
    for (const [evt, ms] of byEvent) {
      if (!is2026(evt)) continue
      const p = buildPrimary(ms, 'other', 'Top-two primary', seriesTicker, evt)
      if (p) out.push([houseKey(st, n), p])
    }
    return out
  }

  // Senate nominee series — keyed by state.
  const sn = t.match(RE_SENATE_NOMINEE)
  if (sn) {
    const [, st, pp] = sn
    const party: PrimaryParty = pp === 'D' ? 'dem' : 'rep'
    for (const [evt, ms] of byEvent) {
      if (!is2026(evt)) continue
      const p = buildPrimary(ms, party, PARTY_LABEL[party], seriesTicker, evt)
      if (p) out.push([st, p])
    }
    return out
  }

  // Louisiana Senate jungle/round (Republican-side round-1 winner).
  if (SENATE_ROUND_SERIES.has(t)) {
    for (const [evt, ms] of byEvent) {
      if (!is2026(evt)) continue
      const p = buildPrimary(ms, 'rep', PARTY_LABEL.rep, seriesTicker, evt)
      if (p) out.push(['LA', p])
    }
    return out
  }

  return out
}

// ─── Snapshot cache ─────────────────────────────────────────────────────────
const TTL_MS = 15 * 60_000
const TTL_DEGRADED_MS = 60_000
const cache: Partial<Record<Chamber, { data: PrimariesData; ts: number; ttl: number }>> = {}

export async function getPrimaries(chamber: Chamber): Promise<PrimariesData> {
  const c = cache[chamber]
  if (c && Date.now() - c.ts < c.ttl) return c.data

  let degraded = false
  const byKeyParty = new Map<string, Primary>() // `${raceKey}::${party}` → primary (marquee overrides rollup)

  try {
    const disc = await discover()
    const seriesList = chamber === 'house' ? disc.house : disc.senate
    // Marquee series should override rollups for the same race+party, so fetch
    // rollups first then marquee. (Rollups are KX{ST}PRIMARY.)
    const ordered = [...seriesList].sort((a, b) => {
      const ar = RE_HOUSE_ROLLUP.test(a) ? 0 : 1
      const br = RE_HOUSE_ROLLUP.test(b) ? 0 : 1
      return ar - br
    })

    const results = await mapPool(ordered, 5, async s => {
      const data = await kalshiFetch(`/markets?series_ticker=${s}&limit=1000`)
      return { s, markets: (data?.markets ?? []) as KalshiMarket[] }
    })

    let any = false
    results.forEach(r => {
      if (r.status !== 'fulfilled') return
      any = true
      for (const [raceKey, primary] of parseSeries(r.value.s, r.value.markets)) {
        byKeyParty.set(`${raceKey}::${primary.party}`, primary)
      }
    })
    if (!any) degraded = true
  } catch (err) {
    console.warn('[kalshi] primaries fetch failed:', err)
    degraded = true
  }

  // Group into races.
  const primariesByKey: Record<string, Primary[]> = {}
  for (const [composite, primary] of byKeyParty) {
    const raceKey = composite.split('::')[0]
    ;(primariesByKey[raceKey] ||= []).push(primary)
  }
  // Stable order within a race: Dem, Rep, then nonpartisan.
  const order: Record<PrimaryParty, number> = { dem: 0, rep: 1, other: 2 }
  for (const k of Object.keys(primariesByKey)) {
    primariesByKey[k].sort((a, b) => order[a.party] - order[b.party])
  }

  console.log(
    `[kalshi] primaries ${chamber}: ${Object.keys(primariesByKey).length} races` +
      (degraded ? ' (DEGRADED)' : ''),
  )

  const data: PrimariesData = { primariesByKey, complete: !degraded }
  cache[chamber] = { data, ts: Date.now(), ttl: degraded ? TTL_DEGRADED_MS : TTL_MS }
  return data
}
