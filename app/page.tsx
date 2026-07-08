'use client'

import { useState, useCallback, useMemo } from 'react'
import useSWR from 'swr'
import dynamic from 'next/dynamic'
import CandidatePanel, { type PanelData } from '@/components/CandidatePanel'
import SummaryBar, { type SummaryCard } from '@/components/SummaryBar'
import BalanceBar from '@/components/BalanceBar'
import type {
  Chamber, Race, District, SenateData, HouseData, SenateProjection, HouseProjection,
  PrimariesData, Primary,
} from '@/lib/types'

const SenateMap = dynamic(() => import('@/components/SenateMap'), { ssr: false })
const HouseMap = dynamic(() => import('@/components/HouseMap'), { ssr: false })

const EMPTY_SENATE_PROJ: SenateProjection = { dem: 0, rep: 0, ind: 0 }
const EMPTY_HOUSE_PROJ: HouseProjection = { dem: 0, rep: 0, tossup: 0 }

const STATE_NAMES: Record<string, string> = {
  AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',
  CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',
  IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',
  ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',
  MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',
  NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',
  OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',
  TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',
  WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',
}

const senateFetcher = async (url: string): Promise<SenateData> => {
  const res = await fetch(url)
  const data = await res.json()
  return {
    states: Array.isArray(data?.states) ? data.states : [],
    projection: data?.projection ?? EMPTY_SENATE_PROJ,
    control: data?.control,
  }
}

const houseFetcher = async (url: string): Promise<HouseData> => {
  const res = await fetch(url)
  const data = await res.json()
  return {
    districts: Array.isArray(data?.districts) ? data.districts : [],
    projection: data?.projection ?? EMPTY_HOUSE_PROJ,
    control: data?.control,
    marketsCount: data?.marketsCount ?? 0,
  }
}

const primariesFetcher = async (url: string): Promise<PrimariesData> => {
  const res = await fetch(url)
  const data = await res.json()
  return { primariesByKey: data?.primariesByKey ?? {} }
}

// ─── Settled-primary dedup ──────────────────────────────────────────────────
// Active primaries always show. A SETTLED primary shows only if its winner is
// not already named in the race's general-election candidates (so we don't
// repeat a nominee the general already lists). Generic "Democratic"/"Republican"
// general labels don't count as naming anyone → the settled primary still shows.
const norm = (s: string) => s.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim()
const GENERIC = /^(democratic|republican)( party)?$/i

function filterPrimaries(primaries: Primary[], generalCandidates: { name: string }[]): Primary[] {
  const named = new Set(
    generalCandidates.filter(c => !GENERIC.test(c.name)).map(c => norm(c.name)),
  )
  return primaries.filter(p => {
    if (p.status !== 'settled') return true
    const winner = p.candidates.find(c => c.winner) ?? p.candidates[0]
    return !winner || !named.has(norm(winner.name))
  })
}

// ─── Selection → shared PanelData ───────────────────────────────────────────

function raceToPanel(race: Race, primaries: Primary[]): PanelData {
  return {
    kicker: 'Senate',
    title: STATE_NAMES[race.state] ?? race.state,
    hasMarket: race.status === 'kalshi',
    candidates: race.candidates,
    dem_price: race.dem_price,
    rep_price: race.rep_price,
    demTicker: race.demTicker,
    seriesTicker: race.seriesTicker,
    kalshi_url: race.kalshi_url,
    noMarketTitle: race.status === 'no-market' ? 'No Kalshi market open yet' : 'Not up for election in 2026',
    noMarketBody:
      race.status === 'no-market'
        ? 'This seat is up for election in 2026, but no Kalshi prediction market has opened yet. The map shows the current incumbent party.'
        : 'This seat is not on the 2026 ballot.',
    primaries: filterPrimaries(primaries, race.candidates),
    incumbentsLabel: 'Current Senators',
    incumbents: race.senators.map(s => ({
      name: s.name,
      party: s.party,
      bioguideId: s.bioguideId,
      highlightBadge: s.upIn2026 ? 'Up in 2026' : undefined,
      mutedBadge: s.upIn2026 ? undefined : `Next: ${s.nextElectionYear}`,
    })),
  }
}

function districtLabel(d: District): string {
  const state = STATE_NAMES[d.state] ?? d.state
  return d.cd === 'AL' ? `${state} · At-Large` : `${state} · District ${d.cd}`
}

function districtToPanel(d: District, primaries: Primary[]): PanelData {
  return {
    kicker: `House · ${d.code}`,
    title: districtLabel(d),
    hasMarket: d.status === 'kalshi',
    candidates: d.candidates,
    dem_price: d.dem_price,
    rep_price: d.rep_price,
    demTicker: d.demTicker,
    seriesTicker: d.seriesTicker,
    kalshi_url: d.kalshi_url,
    noMarketTitle: 'No Kalshi market for this district.',
    noMarketBody: "Kalshi hasn't opened a prediction market for this race. The map shows it in grey.",
    primaries: filterPrimaries(primaries, d.candidates),
    incumbentsLabel: 'Current Representative',
    incumbents: d.representative
      ? [{ name: d.representative.name, party: d.representative.party, bioguideId: d.representative.bioguideId }]
      : [],
  }
}

// ─── Summary cards ──────────────────────────────────────────────────────────

function senateCards(states: Race[]): SummaryCard[] {
  let dem = 0, rep = 0
  for (const r of states) {
    if (!r.upIn2026) continue
    if (r.status === 'kalshi') {
      const d = r.dem_price ?? 50
      const rp = r.rep_price ?? 50
      if (d >= 55) dem++
      else if (rp >= 55) rep++
    } else if (r.incumbentParty === 'dem') dem++
    else if (r.incumbentParty === 'rep') rep++
  }
  return [
    { label: 'Dem Favored', value: dem, color: '#4a9eff', bg: 'rgba(74,158,255,0.08)', sublabel: '2026 seats' },
    { label: 'Rep Favored', value: rep, color: '#ff6b6b', bg: 'rgba(255,107,107,0.08)', sublabel: '2026 seats' },
  ]
}

function houseCards(proj: HouseProjection): SummaryCard[] {
  return [
    { label: 'Dem Favored', value: proj.dem, color: '#4a9eff', bg: 'rgba(74,158,255,0.08)', sublabel: 'districts' },
    { label: 'Toss-up', value: proj.tossup, color: '#f0a500', bg: 'rgba(240,165,0,0.08)', sublabel: 'districts' },
    { label: 'Rep Favored', value: proj.rep, color: '#ff6b6b', bg: 'rgba(255,107,107,0.08)', sublabel: 'districts' },
  ]
}

export default function Dashboard() {
  const [chamber, setChamber] = useState<Chamber>('senate')
  // Store the raw selection so PanelData recomputes when primaries load.
  const [selRace, setSelRace] = useState<Race | null>(null)
  const [selDistrict, setSelDistrict] = useState<District | null>(null)

  const { data: senateData } = useSWR<SenateData>(
    chamber === 'senate' ? '/api/races/senate' : null,
    senateFetcher,
    { revalidateOnFocus: false, dedupingInterval: 900000 },
  )
  const { data: houseData } = useSWR<HouseData>(
    chamber === 'house' ? '/api/races/house' : null,
    houseFetcher,
    { revalidateOnFocus: false, dedupingInterval: 900000 },
  )
  // Primaries for the active chamber (cached per chamber once visited).
  const { data: primariesData } = useSWR<PrimariesData>(
    `/api/primaries/${chamber}`,
    primariesFetcher,
    { revalidateOnFocus: false, dedupingInterval: 900000 },
  )

  const states = useMemo(() => senateData?.states ?? [], [senateData])
  const districts = useMemo(() => houseData?.districts ?? [], [houseData])
  const upCount = useMemo(() => states.filter(s => s.upIn2026).length, [states])
  const marketsCount = houseData?.marketsCount ?? 0
  const primariesByKey = useMemo(() => primariesData?.primariesByKey ?? {}, [primariesData])

  // Build the panel content reactively from the raw selection + loaded primaries.
  const selected: PanelData | null = useMemo(() => {
    if (chamber === 'senate' && selRace) return raceToPanel(selRace, primariesByKey[selRace.state] ?? [])
    if (chamber === 'house' && selDistrict) return districtToPanel(selDistrict, primariesByKey[selDistrict.code] ?? [])
    return null
  }, [chamber, selRace, selDistrict, primariesByKey])

  const selectedKey = chamber === 'senate' ? selRace?.state ?? null : selDistrict?.code ?? null
  const panelOpen = selected !== null
  const handleClose = useCallback(() => { setSelRace(null); setSelDistrict(null) }, [])

  const handleSelectRace = useCallback((race: Race) => setSelRace(race), [])
  const handleSelectDistrict = useCallback((d: District) => setSelDistrict(d), [])

  const switchChamber = useCallback((c: Chamber) => {
    setChamber(c)
    setSelRace(null)
    setSelDistrict(null)
  }, [])

  const isSenate = chamber === 'senate'

  return (
    <div className="h-screen flex overflow-hidden">
      {/* Main column — fills the viewport; the map flexes to absorb leftover space. */}
      <div
        className="flex-1 flex flex-col min-w-0 transition-all duration-[250ms]"
        style={{ marginRight: panelOpen ? 320 : 0 }}
      >
        {/* Header */}
        <header className="shrink-0 h-14 border-b border-[#21262d] bg-[#0d1117] flex items-center justify-between px-6">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded bg-gradient-to-br from-[#4a9eff] to-[#ff6b6b] flex items-center justify-center">
              <span className="text-white text-xs font-black">EO</span>
            </div>
            <span className="font-bold text-white text-lg tracking-tight">ElectionOdds</span>
            <span className="text-[#8b949e] text-sm hidden sm:inline">2026</span>

            {/* Chamber toggle */}
            <div className="ml-3 flex items-center rounded-lg border border-[#30363d] bg-[#161b22] p-0.5">
              {(['senate', 'house'] as Chamber[]).map(c => (
                <button
                  key={c}
                  onClick={() => switchChamber(c)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold capitalize transition-colors ${
                    chamber === c ? 'bg-[#1f6feb] text-white' : 'text-[#8b949e] hover:text-white'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <a
            href="https://kalshi.com"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#30363d] text-[#8b949e] hover:text-white hover:border-[#8b949e] text-xs transition-colors"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
            Kalshi
          </a>
        </header>

        {/* Balance-of-power header */}
        {isSenate ? (
          <BalanceBar chamber="senate" projection={senateData?.projection ?? EMPTY_SENATE_PROJ} />
        ) : (
          <BalanceBar chamber="house" projection={houseData?.projection ?? EMPTY_HOUSE_PROJ} />
        )}

        {/* Compact title strip */}
        <div className="shrink-0 px-6 py-2 flex items-baseline gap-2 border-b border-[#21262d]">
          <h1 className="text-sm font-bold text-white">
            {isSenate ? 'Senate Races' : 'House Races'} <span className="text-[#8b949e] font-normal">· 2026 Midterms</span>
          </h1>
          <p className="text-[#484f58] text-xs ml-auto">
            {isSenate
              ? `All 50 states · ${upCount} up in 2026 · click a state`
              : `All 435 districts · ${marketsCount} with a live market · click a district`}
          </p>
        </div>

        {/* Map — flexes to fill remaining height */}
        <div className="flex-1 min-h-0 px-4 sm:px-6 py-3">
          {isSenate ? (
            <SenateMap races={states} onSelect={handleSelectRace} selectedState={selectedKey} />
          ) : (
            <HouseMap districts={districts} onSelect={handleSelectDistrict} selectedCode={selectedKey} />
          )}
        </div>

        {/* Summary */}
        {isSenate ? (
          <SummaryBar
            control={senateData?.control}
            controlLabel="Senate Control · Kalshi Market"
            controlCaption="Live market odds each party wins Senate control in 2026"
            cards={senateCards(states)}
          />
        ) : (
          <SummaryBar
            control={houseData?.control}
            controlLabel="House Control · Kalshi Market"
            controlCaption="Live market odds each party wins House control in 2026"
            cards={houseCards(houseData?.projection ?? EMPTY_HOUSE_PROJ)}
          />
        )}

        {/* Footer */}
        <footer className="shrink-0 px-6 py-1.5 border-t border-[#21262d] flex items-center justify-between">
          <p className="text-[#484f58] text-[10px]">
            Odds from{' '}
            <a href="https://kalshi.com" target="_blank" rel="noopener noreferrer" className="text-[#8b949e] hover:text-white">Kalshi</a>
            {' '}· Census boundaries · unitedstates.github.io members · refreshed every 15 min
          </p>
          <p className="text-[#484f58] text-[10px]">Not financial or political advice</p>
        </footer>
      </div>

      <CandidatePanel data={selected} onClose={handleClose} />

      {panelOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 sm:hidden" onClick={handleClose} />
      )}
    </div>
  )
}
