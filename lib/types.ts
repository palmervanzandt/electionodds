// ─── Shared ─────────────────────────────────────────────────────────────────

export type Chamber = 'senate' | 'house'

export type Party = 'dem' | 'rep' | 'ind'

export type Candidate = {
  name: string
  party: Party
  // Set only when this Kalshi candidate exactly matches a sitting member, so we
  // can show their official photo; otherwise undefined → initials.
  bioguideId?: string
}

export type OddsPoint = {
  date: string
  dem_price: number
  rep_price: number
}

// ─── Senate ─────────────────────────────────────────────────────────────────

// A sitting senator for a state, shown in the panel's "Current Senators"
// section independent of any Kalshi market.
export type StateSenator = {
  name: string
  party: Party
  bioguideId?: string
  upIn2026: boolean
  // Year of this seat's next election (Nov), derived from term end − 1.
  nextElectionYear: number
}

// How a state's seat is being represented on the map:
//  kalshi    — 2026 race with a live Kalshi market (color by odds)
//  no-market — 2026 race but no Kalshi market yet (color by incumbent party)
//  not-up    — no race in 2026 (muted incumbent-party color)
export type SeatStatus = 'kalshi' | 'no-market' | 'not-up'

export type Race = {
  state: string
  chamber: 'senate'
  status: SeatStatus
  upIn2026: boolean

  // Current senator context — always present
  incumbentName: string
  incumbentParty: Party
  termEnd: string

  // Both of the state's sitting senators (always present, market or not).
  senators: StateSenator[]

  // Kalshi market data — present only when status === 'kalshi'
  ticker?: string        // event_ticker, e.g. SENATEGA-26
  seriesTicker?: string  // SENATEGA — for candlesticks
  demTicker?: string     // SENATEGA-26-D — for candlesticks
  candidates: Candidate[]
  dem_price?: number
  rep_price?: number
  kalshi_url?: string
}

export type SenateProjection = {
  dem: number
  rep: number
  ind: number
}

// Kalshi's overall market on which party wins Senate control in 2026.
export type SenateControl = {
  dem: number // 0-100 implied probability Democrats win control
  rep: number // 0-100 implied probability Republicans win control
  ticker: string
  url: string
}

export type SenateData = {
  states: Race[]
  projection: SenateProjection
  control?: SenateControl
  // false when at least one 2026 seat couldn't be fetched and had no cached
  // value to fall back on — the snapshot is incomplete and cached only briefly.
  complete?: boolean
}

// ─── House ──────────────────────────────────────────────────────────────────

// The sitting U.S. Representative for a district, shown in the panel's
// "Current Representative" section independent of any Kalshi market.
export type Representative = {
  name: string
  party: Party
  bioguideId?: string
}

// How a district is represented on the map:
//  kalshi    — has a live Kalshi "which party wins" market (color by odds)
//  no-market — no Kalshi market (rendered grey)
export type DistrictStatus = 'kalshi' | 'no-market'

export type District = {
  // Canonical key joining Kalshi ↔ map geometry, e.g. "CA-47", "WY-AL".
  code: string
  state: string // "CA"
  // District number as shown, "47" or "AL" for at-large.
  cd: string

  status: DistrictStatus

  // Current representative context — present when known.
  representative?: Representative

  // Kalshi market data — present only when status === 'kalshi'.
  ticker?: string        // event_ticker, e.g. KXHOUSERACE-CA47-26 or HOUSEME2-26
  seriesTicker?: string  // KXHOUSERACE / HOUSEME2 — needed for candlesticks
  demTicker?: string     // actual Dem market ticker (-D / -DEM) for candlesticks
  candidates: Candidate[]
  dem_price?: number     // raw 0-100 implied prob the Democrat wins (matches Kalshi)
  rep_price?: number     // raw 0-100 implied prob the Republican wins
  kalshi_url?: string
}

export type HouseProjection = {
  dem: number
  rep: number
  tossup: number
}

// Kalshi's overall market on which party controls the House in 2026 (CONTROLH-2026).
export type HouseControl = {
  dem: number
  rep: number
  ticker: string
  url: string
}

export type HouseData = {
  districts: District[]
  projection: HouseProjection
  control?: HouseControl
  // How many of the 435 districts have a live Kalshi market.
  marketsCount: number
  complete?: boolean
}

// ─── Primaries (shared shape for both chambers) ─────────────────────────────
// A primary is intra-party and multi-candidate, NOT binary D-vs-R. The same
// model serves Senate (attached to a state) and House (attached to a district):
// a race → list of candidates, each with a win %.

export type PrimaryParty = 'dem' | 'rep' | 'other' // 'other' = nonpartisan top-two/top-four

export type PrimaryCandidate = {
  name: string                 // from Kalshi yes_sub_title — real data only
  price: number                // normalized 0-100: this candidate ÷ sum of all candidates
  rawPrice: number             // raw Kalshi price (last-traded, else mid)
  ticker: string               // candidate market ticker — for the odds-history chart
  winner?: boolean             // settled races: the candidate who won
  bioguideId?: string          // set only when this candidate is a matched incumbent
}

export type Primary = {
  party: PrimaryParty
  label: string                // "Democratic primary" / "Republican primary" / "Top-two primary"
  status: 'active' | 'settled'
  seriesTicker: string         // for candlesticks
  eventTicker: string
  kalshi_url?: string
  candidates: PrimaryCandidate[] // sorted high → low
}

// All primaries for a chamber, keyed by race: Senate state abbr ("GA") or House
// district code ("CA-47" / "WY-AL").
export type PrimariesData = {
  primariesByKey: Record<string, Primary[]>
  complete?: boolean
}
