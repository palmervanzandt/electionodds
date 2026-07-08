import type { Party } from './types'

const LEGISLATORS_URL =
  'https://unitedstates.github.io/congress-legislators/legislators-current.json'

export type Rep = {
  name: string
  firstName: string
  lastName: string
  state: string
  // District as a canonical key fragment: "47", "AL" for at-large.
  cd: string
  party: Party
  bioguideId: string
}

type RawTerm = {
  type: string
  state: string
  party: string
  district?: number
  start: string
  end: string
}

type RawLegislator = {
  id: { bioguide?: string }
  name: { official_full?: string; first?: string; last?: string }
  terms: RawTerm[]
}

function mapParty(p: string): Party {
  if (p === 'Democrat') return 'dem'
  if (p === 'Republican') return 'rep'
  return 'ind'
}

// Canonical district key fragment shared with the Kalshi/market side and the
// map geometry: at-large (district 0) → "AL", otherwise the bare number.
export function districtKey(state: string, cd: string | number): string {
  const s = String(cd).toUpperCase()
  if (s === '0' || s === '00' || s === 'AL') return `${state}-AL`
  return `${state}-${parseInt(s, 10)}`
}

// Module-level cache so we fetch the multi-MB roster at most once per TTL.
let cache: { reps: Map<string, Rep>; ts: number } | null = null
const TTL_MS = 86_400_000 // 24h

// Current U.S. Representatives keyed by canonical district code ("CA-47").
export async function getCurrentReps(): Promise<Map<string, Rep>> {
  if (cache && Date.now() - cache.ts < TTL_MS) return cache.reps

  // no-store: the roster is multi-MB (over Next's 2MB data-cache limit); our own
  // module cache (TTL_MS) provides the caching instead.
  const res = await fetch(LEGISLATORS_URL, { cache: 'no-store' })
  if (!res.ok) throw new Error(`legislators-current ${res.status}`)
  const data: RawLegislator[] = await res.json()

  const reps = new Map<string, Rep>()
  for (const leg of data) {
    // The member's CURRENT seat is their last term. Only include sitting reps —
    // skip anyone whose current term is in the Senate (e.g. a former rep now a
    // senator), whose stale old district would otherwise be mis-attributed.
    const latest = leg.terms[leg.terms.length - 1]
    if (!latest || latest.type !== 'rep') continue
    // At-large seats carry district 0 (or omit it); normalize both to "AL".
    const cd = latest.district == null || latest.district === 0 ? 'AL' : String(latest.district)
    reps.set(districtKey(latest.state, cd), {
      name:
        leg.name.official_full ??
        `${leg.name.first ?? ''} ${leg.name.last ?? ''}`.trim(),
      firstName: leg.name.first ?? '',
      lastName: leg.name.last ?? '',
      state: latest.state,
      cd: cd === 'AL' ? 'AL' : String(parseInt(cd, 10)),
      party: mapParty(latest.party),
      bioguideId: leg.id?.bioguide ?? '',
    })
  }

  cache = { reps, ts: Date.now() }
  return reps
}
