import type { Party } from './types'

const LEGISLATORS_URL =
  'https://unitedstates.github.io/congress-legislators/legislators-current.json'

export type Senator = {
  name: string
  // Structured first/last (e.g. "Susan" / "Collins") — used to confidently
  // match a Kalshi display name like "Susan Collins" to "Susan M. Collins".
  firstName: string
  lastName: string
  state: string
  party: Party
  termStart: string
  termEnd: string
  upIn2026: boolean
  // Bioguide ID (e.g. "W000805") — keys the official congressional photo.
  bioguideId: string
}

type RawTerm = {
  type: string
  state: string
  party: string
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

// The November (even-year) election year for a seat, derived from its term end.
// Regular terms end Jan of an ODD year (election was the prior even year);
// special-election appointment terms (e.g. Husted/OH, Moody/FL filling Vance &
// Rubio) end on the even-year election day itself. Rounding the end year down
// to the nearest even year yields the election year in both cases.
export function nextElectionYearFor(termEnd: string): number {
  const y = parseInt(termEnd.slice(0, 4), 10)
  if (!Number.isFinite(y)) return 0
  return y % 2 === 0 ? y : y - 1
}

// A seat is "up in 2026" if its next election (regular or special) is in 2026.
// Derived from the data rather than hardcoding the class.
export function isUpIn2026(termEnd: string): boolean {
  return nextElectionYearFor(termEnd) === 2026
}

// Module-level cache so we fetch the multi-MB roster at most once per TTL.
let cache: { senators: Senator[]; ts: number } | null = null
const TTL_MS = 86_400_000 // 24h

export async function getCurrentSenators(): Promise<Senator[]> {
  if (cache && Date.now() - cache.ts < TTL_MS) return cache.senators

  // no-store: the roster is multi-MB (over Next's 2MB data-cache limit); our own
  // module cache (TTL_MS) provides the caching instead.
  const res = await fetch(LEGISLATORS_URL, { cache: 'no-store' })
  if (!res.ok) throw new Error(`legislators-current ${res.status}`)
  const data: RawLegislator[] = await res.json()

  const senators: Senator[] = []
  for (const leg of data) {
    const senTerms = leg.terms.filter(t => t.type === 'sen')
    if (senTerms.length === 0) continue
    // Terms are listed chronologically; the last sen term is the current one.
    const latest = senTerms[senTerms.length - 1]
    senators.push({
      name:
        leg.name.official_full ??
        `${leg.name.first ?? ''} ${leg.name.last ?? ''}`.trim(),
      firstName: leg.name.first ?? '',
      lastName: leg.name.last ?? '',
      state: latest.state,
      party: mapParty(latest.party),
      termStart: latest.start,
      termEnd: latest.end,
      upIn2026: isUpIn2026(latest.end),
      bioguideId: leg.id?.bioguide ?? '',
    })
  }

  cache = { senators, ts: Date.now() }
  return senators
}
