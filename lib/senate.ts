import { kalshiFetch, mapPool, type KalshiMarket } from './kalshi'
import type { Race, Candidate, SenateData, Party, SenateProjection, StateSenator, SenateControl } from './types'
import { getCurrentSenators, nextElectionYearFor, type Senator } from './legislators'

// ─── Price helpers ────────────────────────────────────────────────────────────

/** yes_bid_dollars is a dollar string "0.74" → 74.0 */
function midPrice(m: KalshiMarket): number | null {
  const bid = m.yes_bid_dollars != null ? parseFloat(m.yes_bid_dollars) : null
  const ask = m.yes_ask_dollars != null ? parseFloat(m.yes_ask_dollars) : null
  const last = m.last_price_dollars != null ? parseFloat(m.last_price_dollars) : null

  let mid: number | null = null
  if (bid != null && ask != null) mid = (bid + ask) / 2
  else if (last != null) mid = last
  else if (bid != null) mid = bid

  return mid != null ? Math.round(mid * 1000) / 10 : null // → 0-100 with 1dp
}

// ─── Senate ───────────────────────────────────────────────────────────────────

// All 50 states, fixed order — drives deterministic rendering.
const SENATE_STATES = [
  'AK','AL','AR','AZ','CA','CO','CT','DE','FL','GA',
  'HI','IA','ID','IL','IN','KS','KY','LA','MA','MD',
  'ME','MI','MN','MO','MS','MT','NC','ND','NE','NH',
  'NJ','NM','NV','NY','OH','OK','OR','PA','RI','SC',
  'SD','TN','TX','UT','VA','VT','WA','WI','WV','WY',
]

// State name → abbreviation, for verifying a market against the state named in
// its own title/rules (Kalshi sometimes files a race under the wrong ticker —
// e.g. the Kentucky race lives under SENATELA-26). Tested longest-first so
// "West Virginia" matches before "Virginia".
const STATE_NAME_TO_ABBR: Record<string, string> = {
  Alabama:'AL', Alaska:'AK', Arizona:'AZ', Arkansas:'AR', California:'CA',
  Colorado:'CO', Connecticut:'CT', Delaware:'DE', Florida:'FL', Georgia:'GA',
  Hawaii:'HI', Idaho:'ID', Illinois:'IL', Indiana:'IN', Iowa:'IA', Kansas:'KS',
  Kentucky:'KY', Louisiana:'LA', Maine:'ME', Maryland:'MD', Massachusetts:'MA',
  Michigan:'MI', Minnesota:'MN', Mississippi:'MS', Missouri:'MO', Montana:'MT',
  Nebraska:'NE', Nevada:'NV', 'New Hampshire':'NH', 'New Jersey':'NJ',
  'New Mexico':'NM', 'New York':'NY', 'North Carolina':'NC', 'North Dakota':'ND',
  Ohio:'OH', Oklahoma:'OK', Oregon:'OR', Pennsylvania:'PA', 'Rhode Island':'RI',
  'South Carolina':'SC', 'South Dakota':'SD', Tennessee:'TN', Texas:'TX',
  Utah:'UT', Vermont:'VT', 'West Virginia':'WV', Virginia:'VA', Washington:'WA',
  Wisconsin:'WI', Wyoming:'WY',
}
const STATE_NAMES_BY_LEN = Object.keys(STATE_NAME_TO_ABBR).sort((a, b) => b.length - a.length)

// The state a market actually concerns, read from its title/rules rather than
// trusting the ticker. Returns null if no state name is found.
function detectMarketState(m: KalshiMarket): string | null {
  const text = `${m.title ?? ''} | ${m.rules_primary ?? ''}`
  for (const name of STATE_NAMES_BY_LEN) {
    if (text.includes(name)) return STATE_NAME_TO_ABBR[name]
  }
  return null
}

type SenateMarket = {
  state: string // the state the market actually concerns (verified, not assumed)
  ticker: string        // event_ticker, e.g. SENATEGA-26
  seriesTicker: string  // SENATEGA — for candlesticks
  demTicker: string     // SENATEGA-26-D — for candlesticks
  url: string
  dem: number
  rep: number
  candidates: Candidate[]
}

// Build a SenateMarket from a candidate market list, tagged with the state it
// *actually* concerns (read from each market's title/rules) so a mis-filed
// ticker lands on the right state. `requireDetected` rejects markets whose text
// names no state — used for speculative series lookups where we can't trust the
// queried ticker at all. Returns null when there's no usable D/R pair.
function buildSenateMarket(
  markets: KalshiMarket[],
  expectedState: string,
  requireDetected: boolean,
): SenateMarket | null {
  const dem = markets.find(m => m.ticker.endsWith('-D'))
  const rep = markets.find(m => m.ticker.endsWith('-R'))
  if (!dem || !rep) return null

  const demPrice = midPrice(dem)
  const repPrice = midPrice(rep)
  if (demPrice === null && repPrice === null) return null

  const detected = detectMarketState(dem) ?? detectMarketState(rep)
  if (requireDetected && !detected) return null
  const actualState = detected ?? expectedState
  if (detected && detected !== expectedState) {
    console.warn(`[kalshi] ${dem.event_ticker} is actually the ${detected} race (queried ${expectedState}); remapping`)
  }

  const candidates: Candidate[] = []
  const demName = dem.yes_sub_title?.trim()
  const repName = rep.yes_sub_title?.trim()
  if (demName) candidates.push({ name: demName, party: 'dem' })
  if (repName) candidates.push({ name: repName, party: 'rep' })

  const eventTicker = dem.event_ticker // e.g. SENATEGA-26
  return {
    state: actualState,
    ticker: eventTicker,
    seriesTicker: eventTicker.slice(0, eventTicker.lastIndexOf('-')), // SENATEGA-26 → SENATEGA
    demTicker: `${eventTicker}-D`,
    url: `https://kalshi.com/events/${eventTicker}`,
    dem: demPrice ?? 100 - (repPrice ?? 50),
    rep: repPrice ?? 100 - (demPrice ?? 50),
    candidates,
  }
}

// Fetch the 2026 Kalshi winner market by event ticker (the standard path).
async function fetchSenateMarket(eventTicker: string, expectedState: string): Promise<SenateMarket | null> {
  const data = await kalshiFetch(`/markets?event_ticker=${eventTicker}&limit=10`)
  return buildSenateMarket(data?.markets ?? [], expectedState, false)
}

// Fallback: some states' winner markets live under a KX-prefixed series with a
// non-standard event suffix (e.g. Louisiana → series KXSENATELA, event
// KXSENATELA-26NOV). Query by series and accept only an active 2026 market whose
// own text names a state, so we never attach the wrong race.
async function fetchSenateMarketBySeries(seriesTicker: string, expectedState: string): Promise<SenateMarket | null> {
  const data = await kalshiFetch(`/markets?series_ticker=${seriesTicker}&limit=40`)
  const markets: KalshiMarket[] = ((data?.markets ?? []) as KalshiMarket[]).filter(
    m => m.event_ticker.includes('-26') && m.status === 'active',
  )
  return buildSenateMarket(markets, expectedState, true)
}

// Kalshi's overall Senate-control market (CONTROLS-2026).
async function fetchSenateControl(): Promise<SenateControl | null> {
  const data = await kalshiFetch(`/markets?event_ticker=CONTROLS-2026&limit=10`)
  const markets: KalshiMarket[] = data?.markets ?? []
  const dem = markets.find(m => m.ticker.endsWith('-D'))
  const rep = markets.find(m => m.ticker.endsWith('-R'))
  if (!dem || !rep) return null
  const demPrice = midPrice(dem)
  const repPrice = midPrice(rep)
  if (demPrice === null && repPrice === null) return null
  return {
    dem: demPrice ?? 100 - (repPrice ?? 50),
    rep: repPrice ?? 100 - (demPrice ?? 50),
    ticker: 'CONTROLS-2026',
    url: 'https://kalshi.com/events/CONTROLS-2026',
  }
}

function toStateSenator(s: Senator): StateSenator {
  return {
    name: s.name,
    party: s.party,
    bioguideId: s.bioguideId || undefined,
    upIn2026: s.upIn2026,
    nextElectionYear: nextElectionYearFor(s.termEnd),
  }
}

// Confident match only — never aggressive fuzzy-matching, since a wrong photo
// is worse than none. A Kalshi candidate maps to a sitting senator's bioguide
// only when, within the same state, the party matches AND the name matches
// either the full official name or the structured first+last.
function matchSenatorBioguide(name: string, party: Party, stateSenators: Senator[]): string | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()
  const target = norm(name)
  if (!target) return undefined
  const hit = stateSenators.find(s => {
    if (s.party !== party) return false
    const full = norm(s.name)
    const firstLast = norm(`${s.firstName} ${s.lastName}`)
    return target === full || (!!s.firstName && !!s.lastName && target === firstLast)
  })
  return hit?.bioguideId || undefined
}

// Pick the representative seat for a state's map color:
//  - the seat up in 2026 if there is one, otherwise
//  - the senior senator (earliest term start).
function representativeSeat(senators: Senator[]): { senator: Senator | null; upIn2026: boolean } {
  const up = senators.find(s => s.upIn2026)
  if (up) return { senator: up, upIn2026: true }
  const senior = [...senators].sort((a, b) => a.termStart.localeCompare(b.termStart))[0] ?? null
  return { senator: senior, upIn2026: false }
}

// ─── Senate snapshot cache ──────────────────────────────────────────────────
const SENATE_TTL_MS = 15 * 60_000
const SENATE_TTL_DEGRADED_MS = 60_000
let senateCache: { data: SenateData; ts: number; ttl: number } | null = null

const lastGoodMarket = new Map<string, SenateMarket>()
let lastGoodControl: SenateControl | null = null

export async function getSenateData(): Promise<SenateData> {
  if (senateCache && Date.now() - senateCache.ts < senateCache.ttl) {
    return senateCache.data
  }

  // 1. Current 100 senators (incumbent party + 2026 class), cached.
  const senators = await getCurrentSenators()
  const byState = new Map<string, Senator[]>()
  for (const s of senators) {
    const arr = byState.get(s.state) ?? []
    arr.push(s)
    byState.set(s.state, arr)
  }

  // 2. Only the 2026 class has a market worth fetching. Fetch those with bounded
  //    concurrency (not a 50-wide burst). Special elections (appointed 2026
  //    seats) live under an "S"-suffixed ticker (SENATEOHS-26).
  const upRaces = SENATE_STATES.flatMap(st => {
    const upSeat = (byState.get(st) ?? []).find(s => s.upIn2026)
    if (!upSeat) return []
    const special = parseInt(upSeat.termEnd.slice(0, 4), 10) % 2 === 0
    return [{ state: st, eventTicker: `SENATE${st}${special ? 'S' : ''}-26` }]
  })
  const [settled, controlResult] = await Promise.all([
    mapPool(upRaces, 5, r => fetchSenateMarket(r.eventTicker, r.state)),
    fetchSenateControl().catch(e => {
      console.warn('[kalshi] senate control fetch failed:', e)
      return null
    }),
  ])
  const control = controlResult ?? lastGoodControl ?? undefined
  if (controlResult) lastGoodControl = controlResult

  const marketByState = new Map<string, SenateMarket>()
  let degraded = false
  settled.forEach((res, i) => {
    const st = upRaces[i].state
    if (res.status === 'fulfilled') {
      if (res.value) {
        marketByState.set(res.value.state, res.value)
        lastGoodMarket.set(res.value.state, res.value)
      }
    } else {
      const prev = lastGoodMarket.get(st)
      if (prev) marketByState.set(st, prev)
      else degraded = true
      console.warn(
        `[kalshi] senate ${st} failed (${res.reason}); ` +
          (prev ? 'served last-good snapshot' : 'no fallback → no-market this cycle'),
      )
    }
  })

  // 2b. Any up-state still without a market — try the KX-prefixed winner series.
  const missing = upRaces.filter(r => !marketByState.has(r.state))
  if (missing.length) {
    const probes = missing.flatMap(r => [
      { state: r.state, series: `KXSENATE${r.state}` },
      { state: r.state, series: `KX${r.state}SENATE` },
    ])
    const fb = await mapPool(probes, 5, p => fetchSenateMarketBySeries(p.series, p.state))
    fb.forEach(res => {
      if (res.status === 'fulfilled' && res.value && !marketByState.has(res.value.state)) {
        marketByState.set(res.value.state, res.value)
        lastGoodMarket.set(res.value.state, res.value)
      }
    })
  }

  // 3. Build one Race per state, always all 50 in fixed order.
  const states: Race[] = SENATE_STATES.map(state => {
    const stateSenators = byState.get(state) ?? []
    const { senator, upIn2026 } = representativeSeat(stateSenators)
    const incumbentName = senator?.name ?? 'Unknown'
    const incumbentParty: Party = senator?.party ?? 'ind'
    const termEnd = senator?.termEnd ?? ''
    const sortedSenators: StateSenator[] = [...stateSenators]
      .sort((a, b) =>
        Number(b.upIn2026) - Number(a.upIn2026) || a.termStart.localeCompare(b.termStart),
      )
      .map(toStateSenator)
    const market = upIn2026 ? marketByState.get(state) : undefined

    if (market) {
      const candidates: Candidate[] = market.candidates.map(c => ({
        ...c,
        bioguideId: matchSenatorBioguide(c.name, c.party, stateSenators),
      }))
      return {
        state, chamber: 'senate', status: 'kalshi', upIn2026,
        incumbentName, incumbentParty, termEnd, senators: sortedSenators,
        ticker: market.ticker,
        seriesTicker: market.seriesTicker,
        demTicker: market.demTicker,
        candidates,
        dem_price: market.dem,
        rep_price: market.rep,
        kalshi_url: market.url,
      }
    }
    return {
      state, chamber: 'senate',
      status: upIn2026 ? 'no-market' : 'not-up',
      upIn2026, incumbentName, incumbentParty, termEnd, senators: sortedSenators,
      candidates: [],
    }
  })

  // 4. Projection across all 100 seats.
  const projection: SenateProjection = { dem: 0, rep: 0, ind: 0 }
  for (const s of senators) {
    let party: Party = s.party
    if (s.upIn2026) {
      const m = marketByState.get(s.state)
      if (m) party = m.dem >= m.rep ? 'dem' : 'rep'
    }
    projection[party]++
  }

  const live = marketByState.size
  console.log(
    `[kalshi] senate: ${upRaces.length} up in 2026, ${live} live markets, ` +
      `projection D${projection.dem}/R${projection.rep}/I${projection.ind}` +
      (degraded ? ' (DEGRADED — some states unavailable)' : ''),
  )

  const data: SenateData = { states, projection, control, complete: !degraded }
  senateCache = {
    data,
    ts: Date.now(),
    ttl: degraded ? SENATE_TTL_DEGRADED_MS : SENATE_TTL_MS,
  }
  return data
}
