import { kalshiFetch, mapPool, type KalshiMarket } from './kalshi'
import type { District, Candidate, Party, HouseProjection, HouseControl, HouseData, Representative } from './types'
import { getCurrentReps, districtKey, type Rep } from './representatives'

type KalshiSeries = { ticker: string; title?: string; category?: string }

// ─── Price helpers ────────────────────────────────────────────────────────────

/**
 * yes price (dollar strings "0.74") → 0-100 implied probability, or null.
 * Mirrors what Kalshi's site shows: the last traded price when there's a real
 * trade, falling back to the bid/ask midpoint (then a single side) when a
 * market hasn't traded — so values match Kalshi for liquid markets and stay
 * sensible for thin ones (where last is 0/absent).
 */
function midPrice(m: KalshiMarket): number | null {
  const bid = m.yes_bid_dollars != null ? parseFloat(m.yes_bid_dollars) : null
  const ask = m.yes_ask_dollars != null ? parseFloat(m.yes_ask_dollars) : null
  const last = m.last_price_dollars != null ? parseFloat(m.last_price_dollars) : null

  let px: number | null = null
  if (last != null && last > 0) px = last                 // Kalshi's displayed price
  else if (bid != null && ask != null) px = (bid + ask) / 2
  else if (bid != null) px = bid
  else if (ask != null) px = ask

  return px != null ? Math.round(px * 1000) / 10 : null // → 0-100 with 1dp
}

// Normalized Democratic win probability (0-100) from the two raw per-side
// prices. Raw Kalshi prices needn't sum to 100 (independent markets, spreads),
// so for a single "who leads" signal — coloring, projection — we renormalize.
function normalizedDem(dem: number, rep: number): number {
  const total = dem + rep || 100
  return (dem / total) * 100
}

// ─── District parsing ──────────────────────────────────────────────────────────

// The district a market concerns, read from its title — the most reliable
// source ("Will Republican win the House race for CA-47?"). Falls back to the
// event ticker. Returns a canonical code like "CA-47" / "WY-AL", or null.
function detectDistrict(m: KalshiMarket): string | null {
  const fromTitle = m.title?.match(/House race for ([A-Z]{2})-?(\d{1,2}|AL)\b/i)
  if (fromTitle) return districtKey(fromTitle[1].toUpperCase(), fromTitle[2])

  const e = m.event_ticker || ''
  let mt = e.match(/^KXHOUSERACE-([A-Z]{2})(\d{2}|AL)-26$/)
  if (mt) return districtKey(mt[1], mt[2])
  mt = e.match(/^(?:KX)?HOUSE([A-Z]{2})(\d{1,2}|AL)S?-26$/)
  if (mt) return districtKey(mt[1], mt[2])
  return null
}

// Whether a series ticker is a per-district legacy House winner series
// (HOUSECA47, KXHOUSEUT03, HOUSEAKAL, HOUSEVA11S…). The systematic
// `KXHOUSERACE` series is handled separately and excluded here.
function isLegacyHouseSeries(ticker: string): boolean {
  return /^(?:KX)?HOUSE([A-Z]{2})(\d{1,2}|AL)S?$/.test(ticker)
}

// ─── District market assembly ──────────────────────────────────────────────────

type DistrictMarket = {
  code: string
  seriesTicker: string
  eventTicker: string
  demMarketTicker: string // the actual Dem market ticker (-D / -DEM) for candlesticks
  url: string
  dem: number // raw 0-100 (matches Kalshi)
  rep: number
  candidates: Candidate[]
}

const GENERIC_PARTY = /^(democratic|republican)( party)?$/i

// Kalshi's public web URL for a specific market/event. The path form
// /markets/{series}/{event} resolves the exact event; the older
// /events/{event} form fails for multi-event series (it falls back to the
// series default), which is why links must be built this way.
function kalshiMarketUrl(seriesTicker: string, eventTicker: string): string {
  return `https://kalshi.com/markets/${seriesTicker.toLowerCase()}/${eventTicker.toLowerCase()}`
}
// Party outcome suffixes vary across series: -D/-R (most) and -DEM/-GOP (some
// legacy series, e.g. KXHOUSENC11). Candidate-level markets use name initials.
const isDemTicker = (t: string) => /-(D|DEM)$/.test(t)
const isRepTicker = (t: string) => /-(R|GOP)$/.test(t)

// Build a DistrictMarket from the two party markets of a single event. Prices
// are the RAW per-side Kalshi prices (each candidate's own market) so they match
// what Kalshi shows and needn't sum to 100; coloring/projection normalize
// separately. `seriesTicker` is the series the markets were fetched under (the
// market objects don't carry it, and it can't be sliced from the event ticker —
// KXHOUSERACE-ME01-26 belongs to series KXHOUSERACE, not KXHOUSERACE-ME01).
// Returns null when there's no usable D/R pair.
function buildDistrictMarket(markets: KalshiMarket[], seriesTicker: string): DistrictMarket | null {
  const dem = markets.find(m => isDemTicker(m.ticker))
  const rep = markets.find(m => isRepTicker(m.ticker))
  if (!dem || !rep) return null

  const demRaw = midPrice(dem)
  const repRaw = midPrice(rep)
  if (demRaw === null && repRaw === null) return null

  const code = detectDistrict(dem) ?? detectDistrict(rep)
  if (!code) return null

  // Show each side's own price (matching Kalshi). If one side has no price, fall
  // back to the complement of the other so the panel still has two numbers.
  const d = demRaw ?? (repRaw !== null ? Math.round((100 - repRaw) * 10) / 10 : 50)
  const r = repRaw ?? (demRaw !== null ? Math.round((100 - demRaw) * 10) / 10 : 50)

  const candidates: Candidate[] = []
  const demName = dem.yes_sub_title?.trim()
  const repName = rep.yes_sub_title?.trim()
  if (demName) candidates.push({ name: GENERIC_PARTY.test(demName) ? 'Democratic' : demName, party: 'dem' })
  if (repName) candidates.push({ name: GENERIC_PARTY.test(repName) ? 'Republican' : repName, party: 'rep' })

  return {
    code,
    seriesTicker,
    eventTicker: dem.event_ticker,
    demMarketTicker: dem.ticker,
    url: kalshiMarketUrl(seriesTicker, dem.event_ticker),
    dem: d,
    rep: r,
    candidates,
  }
}

// Group a flat market list by event_ticker, then build one DistrictMarket per
// event. The systematic series returns ~720 markets across ~360 events in a
// single call; legacy series return a single event each.
function buildDistrictMarkets(markets: KalshiMarket[], seriesTicker: string): DistrictMarket[] {
  const byEvent = new Map<string, KalshiMarket[]>()
  for (const m of markets) {
    const arr = byEvent.get(m.event_ticker) ?? []
    arr.push(m)
    byEvent.set(m.event_ticker, arr)
  }
  const out: DistrictMarket[] = []
  for (const ms of byEvent.values()) {
    const dm = buildDistrictMarket(ms, seriesTicker)
    if (dm) out.push(dm)
  }
  return out
}

// ─── Discovery ──────────────────────────────────────────────────────────────────

// Discover which House district series exist on Kalshi, dynamically from the
// series list — so coverage stays correct as Kalshi adds markets through 2026.
type Discovery = { hasSystematic: boolean; legacy: string[] }
let discoveryCache: { data: Discovery; ts: number } | null = null
const DISCOVERY_TTL_MS = 6 * 3_600_000 // 6h — the set of series changes slowly

// Fetch every series in a Kalshi category, following the cursor. Each category
// page is large (~MBs), so we use no-store (over Next's 2MB data-cache limit)
// and rely on our own discoveryCache for the TTL.
async function fetchCategorySeries(category: string): Promise<KalshiSeries[]> {
  let all: KalshiSeries[] = []
  let cursor = ''
  for (let i = 0; i < 10; i++) {
    const data = await kalshiFetch(`/series?category=${category}&limit=1000${cursor ? `&cursor=${cursor}` : ''}`)
    const series: KalshiSeries[] = data?.series ?? []
    all = all.concat(series)
    cursor = data?.cursor
    if (!cursor || series.length === 0) break
  }
  return all
}

async function discoverHouseSeries(): Promise<Discovery> {
  if (discoveryCache && Date.now() - discoveryCache.ts < DISCOVERY_TTL_MS) {
    return discoveryCache.data
  }
  // House winner series live under category "Elections"; we also scan "Politics"
  // so the discovery stays correct if Kalshi recategorizes. Ticker-pattern
  // filtering excludes non-district noise (e.g. "Virginia House of Delegates").
  const [elections, politics] = await Promise.all([
    fetchCategorySeries('Elections'),
    fetchCategorySeries('Politics').catch(() => [] as KalshiSeries[]),
  ])
  let hasSystematic = false
  const legacy = new Set<string>()
  for (const s of [...elections, ...politics]) {
    const t = (s.ticker || '').toUpperCase()
    if (t === 'KXHOUSERACE') hasSystematic = true
    else if (isLegacyHouseSeries(t)) legacy.add(s.ticker)
  }
  const result: Discovery = { hasSystematic, legacy: [...legacy] }
  console.log(`[kalshi] house discovery: ${elections.length}+${politics.length} series, systematic=${hasSystematic}, legacy=${result.legacy.length}`)
  discoveryCache = { data: result, ts: Date.now() }
  return result
}

// Kalshi's overall House-control market (CONTROLH-2026).
async function fetchHouseControl(): Promise<HouseControl | null> {
  const data = await kalshiFetch(`/markets?event_ticker=CONTROLH-2026&limit=10`)
  const markets: KalshiMarket[] = data?.markets ?? []
  const dem = markets.find(m => isDemTicker(m.ticker))
  const rep = markets.find(m => isRepTicker(m.ticker))
  if (!dem || !rep) return null
  const d = midPrice(dem)
  const r = midPrice(rep)
  if (d === null && r === null) return null
  const dv = d ?? (r !== null ? 100 - r : 50)
  const rv = r ?? (d !== null ? 100 - d : 50)
  const total = dv + rv || 100
  const series = dem.series_ticker || rep.series_ticker || 'CONTROLH'
  return {
    dem: Math.round((dv / total) * 1000) / 10,
    rep: Math.round((rv / total) * 1000) / 10,
    ticker: 'CONTROLH-2026',
    url: kalshiMarketUrl(series, 'CONTROLH-2026'),
  }
}

// ─── Representative matching ────────────────────────────────────────────────────

function matchRepBioguide(name: string, party: Party, rep: Rep | undefined): string | undefined {
  if (!rep || rep.party !== party) return undefined
  const norm = (s: string) => s.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()
  const target = norm(name)
  if (!target) return undefined
  const full = norm(rep.name)
  const firstLast = norm(`${rep.firstName} ${rep.lastName}`)
  if (target === full || (!!rep.firstName && !!rep.lastName && target === firstLast)) return rep.bioguideId
  return undefined
}

function toRepresentative(rep: Rep): Representative {
  return { name: rep.name, party: rep.party, bioguideId: rep.bioguideId || undefined }
}

// ─── House snapshot cache ───────────────────────────────────────────────────────
const HOUSE_TTL_MS = 15 * 60_000
const HOUSE_TTL_DEGRADED_MS = 60_000
let houseCache: { data: HouseData; ts: number; ttl: number } | null = null
let lastGoodMarkets: Map<string, DistrictMarket> | null = null
let lastGoodControl: HouseControl | null = null

export async function getHouseData(): Promise<HouseData> {
  if (houseCache && Date.now() - houseCache.ts < houseCache.ttl) {
    return houseCache.data
  }

  const reps = await getCurrentReps().catch(e => {
    console.warn('[kalshi] reps fetch failed:', e)
    return new Map<string, Rep>()
  })

  let degraded = false
  const marketByCode = new Map<string, DistrictMarket>()

  try {
    const discovery = await discoverHouseSeries()

    const [systematicData, controlResult] = await Promise.all([
      discovery.hasSystematic
        ? kalshiFetch('/markets?series_ticker=KXHOUSERACE&limit=1000')
        : Promise.resolve({ markets: [] }),
      fetchHouseControl().catch(e => {
        console.warn('[kalshi] house control fetch failed:', e)
        return null
      }),
    ])

    // Systematic markets first; legacy (curated, liquid marquee races) take
    // precedence and overwrite where they cover the same district.
    for (const dm of buildDistrictMarkets(systematicData?.markets ?? [], 'KXHOUSERACE')) {
      marketByCode.set(dm.code, dm)
    }

    // Legacy per-district series via the bounded pool (≤5 in flight). Each
    // result is tagged with the series it was fetched under (results preserve
    // input order), since the market objects don't carry the series ticker.
    const legacy = await mapPool(discovery.legacy, 5, s =>
      kalshiFetch(`/markets?series_ticker=${s}&limit=40`),
    )
    legacy.forEach((res, i) => {
      if (res.status !== 'fulfilled') return
      for (const dm of buildDistrictMarkets(res.value?.markets ?? [], discovery.legacy[i])) {
        marketByCode.set(dm.code, dm)
      }
    })

    const control = controlResult ?? lastGoodControl ?? undefined
    if (controlResult) lastGoodControl = controlResult

    if (marketByCode.size === 0) throw new Error('no markets returned')
    lastGoodMarkets = marketByCode

    return finalize(marketByCode, control, reps, false)
  } catch (err) {
    console.warn('[kalshi] house fetch failed:', err)
    if (lastGoodMarkets) {
      return finalize(lastGoodMarkets, lastGoodControl ?? undefined, reps, false)
    }
    degraded = true
    return finalize(marketByCode, lastGoodControl ?? undefined, reps, degraded)
  }
}

function finalize(
  marketByCode: Map<string, DistrictMarket>,
  control: HouseControl | undefined,
  reps: Map<string, Rep>,
  degraded: boolean,
): HouseData {
  // Non-voting delegations (DC + territories) aren't part of the 435 and have no
  // map geometry — exclude them even though Kalshi runs some of their markets.
  const NON_VOTING = new Set(['DC', 'PR', 'VI', 'GU', 'AS', 'MP'])

  const districts: District[] = []
  const projection: HouseProjection = { dem: 0, rep: 0, tossup: 0 }

  for (const [code, m] of marketByCode) {
    const [state, cd] = code.split('-')
    if (NON_VOTING.has(state)) continue
    const rep = reps.get(code)
    const candidates: Candidate[] = m.candidates.map(c => ({
      ...c,
      bioguideId: matchRepBioguide(c.name, c.party, rep),
    }))
    districts.push({
      code, state, cd,
      status: 'kalshi',
      representative: rep ? toRepresentative(rep) : undefined,
      ticker: m.eventTicker,
      seriesTicker: m.seriesTicker,
      demTicker: m.demMarketTicker,
      candidates,
      dem_price: m.dem,
      rep_price: m.rep,
      kalshi_url: m.url,
    })
    // Classify by the normalized lean (raw prices needn't sum to 100, and thin
    // safe seats can have a one-sided quote that would otherwise look like a
    // toss-up).
    const pDem = normalizedDem(m.dem, m.rep)
    if (pDem >= 55) projection.dem++
    else if (pDem <= 45) projection.rep++
    else projection.tossup++
  }

  // Fill in the remaining districts (no Kalshi market) from the current-rep
  // roster, so every district still opens a panel with incumbent context.
  for (const [code, rep] of reps) {
    if (marketByCode.has(code) || NON_VOTING.has(rep.state)) continue
    districts.push({
      code, state: rep.state, cd: rep.cd,
      status: 'no-market',
      representative: toRepresentative(rep),
      candidates: [],
    })
  }

  districts.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))

  const marketsCount = districts.filter(d => d.status === 'kalshi').length
  console.log(
    `[kalshi] house: ${marketsCount} live district markets, ` +
      `projection D${projection.dem}/R${projection.rep}/tossup${projection.tossup}` +
      (degraded ? ' (DEGRADED — Kalshi unavailable)' : ''),
  )

  const data: HouseData = {
    districts,
    projection,
    control,
    marketsCount,
    complete: !degraded,
  }
  houseCache = { data, ts: Date.now(), ttl: degraded ? HOUSE_TTL_DEGRADED_MS : HOUSE_TTL_MS }
  return data
}
