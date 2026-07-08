'use client'

import { useEffect, useRef, useMemo, useState, useCallback } from 'react'
import * as d3 from 'd3'
import * as topojson from 'topojson-client'
import type { Race, Party } from '@/lib/types'

type Props = {
  races: Race[]
  onSelect: (race: Race) => void
  selectedState: string | null
}

type Tooltip = { x: number; y: number; text: string[] } | null

const PARTY_LABEL: Record<Party, string> = { dem: 'Democratic', rep: 'Republican', ind: 'Independent' }
const PARTY_SHORT: Record<Party, string> = { dem: 'D', rep: 'R', ind: 'I' }

// Full-saturation party colors (a 2026 seat with no Kalshi market yet)
const PARTY_FULL: Record<Party, string> = { dem: '#2563b0', rep: '#b03030', ind: '#c79030' }
// Muted/desaturated party colors (no race in 2026)
const PARTY_MUTED: Record<Party, string> = { dem: '#2a3f5c', rep: '#542d2d', ind: '#4f4527' }

function stateColor(race: Race): string {
  if (race.status === 'kalshi') {
    const d = race.dem_price ?? 50
    const r = race.rep_price ?? 50
    if (d >= 70) return '#1a56a0' // D safe
    if (d >= 55) return '#3a7fd4' // D likely
    if (r >= 70) return '#a01a1a' // R safe
    if (r >= 55) return '#d43a3a' // R likely
    return '#f0a500'              // toss-up
  }
  if (race.status === 'no-market') return PARTY_FULL[race.incumbentParty]
  return PARTY_MUTED[race.incumbentParty] // not-up
}

function tooltipLines(race: Race, name: string): string[] {
  if (race.status === 'kalshi') {
    const d = race.dem_price ?? 0
    const r = race.rep_price ?? 0
    const lead = d > r ? 'D' : 'R'
    const pct = Math.max(d, r)
    const label = pct >= 70 ? `${lead} Safe` : pct >= 55 ? `${lead} Likely` : 'Toss-up'
    return [name, `2026 · ${label} (${pct.toFixed(1)}%)`]
  }
  if (race.status === 'no-market') {
    return [name, `2026 race · ${PARTY_LABEL[race.incumbentParty]}-held · no market yet`]
  }
  return [name, `Not up in 2026 · ${race.incumbentName} (${PARTY_SHORT[race.incumbentParty]})`]
}

const FIPS_TO_STATE: Record<string, string> = {
  '01':'AL','02':'AK','04':'AZ','05':'AR','06':'CA','08':'CO','09':'CT','10':'DE',
  '11':'DC','12':'FL','13':'GA','15':'HI','16':'ID','17':'IL','18':'IN','19':'IA',
  '20':'KS','21':'KY','22':'LA','23':'ME','24':'MD','25':'MA','26':'MI','27':'MN',
  '28':'MS','29':'MO','30':'MT','31':'NE','32':'NV','33':'NH','34':'NJ','35':'NM',
  '36':'NY','37':'NC','38':'ND','39':'OH','40':'OK','41':'OR','42':'PA','44':'RI',
  '45':'SC','46':'SD','47':'TN','48':'TX','49':'UT','50':'VT','51':'VA','53':'WA',
  '54':'WV','55':'WI','56':'WY',
}

const STATE_NAMES: Record<string, string> = {
  AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',
  CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',
  HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',
  LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',
  MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',
  NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',
  OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',
  SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',
  WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',
}

export default function SenateMap({ races, onSelect, selectedState }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [tooltip, setTooltip] = useState<Tooltip>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [geoData, setGeoData] = useState<any>(null)

  // States TopoJSON shipped locally — no runtime CDN fetch.
  useEffect(() => {
    fetch('/states.json')
      .then(r => r.json())
      .then(setGeoData)
  }, [])

  const raceByState = useMemo(() => {
    const m = new globalThis.Map<string, Race>()
    for (const r of races) m.set(r.state, r)
    return m
  }, [races])

  const pathGenerator = useMemo(() => d3.geoPath(), [])

  const renderMap = useCallback(() => {
    if (!geoData || !svgRef.current) return
    const svg = d3.select(svgRef.current)
    svg.selectAll('*').remove()

    const topo = geoData
    const states = topojson.feature(topo, topo.objects.states)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const features = (states as any).features as any[]

    svg.selectAll('path.state')
      .data(features)
      .join('path')
      .attr('class', 'state')
      .attr('data-abbr', d => FIPS_TO_STATE[String(d.id).padStart(2, '0')] ?? '')
      .attr('d', d => pathGenerator(d) || '')
      .attr('fill', d => {
        const abbr = FIPS_TO_STATE[String(d.id).padStart(2, '0')]
        const race = abbr ? raceByState.get(abbr) : undefined
        return race ? stateColor(race) : '#21262d'
      })
      .attr('stroke', '#0d1117')
      .attr('stroke-width', 0.5)
      .style('cursor', d => {
        const abbr = FIPS_TO_STATE[String(d.id).padStart(2, '0')]
        return abbr && raceByState.has(abbr) ? 'pointer' : 'default'
      })
      .style('opacity', d => {
        if (!selectedState) return 1
        const abbr = FIPS_TO_STATE[String(d.id).padStart(2, '0')]
        return abbr === selectedState ? 1 : 0.5
      })
      .on('mousemove', (event, d) => {
        const abbr = FIPS_TO_STATE[String(d.id).padStart(2, '0')]
        const race = abbr ? raceByState.get(abbr) : undefined
        if (!race) return
        const rect = svgRef.current!.getBoundingClientRect()
        setTooltip({
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
          text: tooltipLines(race, STATE_NAMES[abbr] || abbr),
        })
      })
      .on('mouseleave', () => setTooltip(null))
      .on('click', (_, d) => {
        const abbr = FIPS_TO_STATE[String(d.id).padStart(2, '0')]
        const race = abbr ? raceByState.get(abbr) : undefined
        if (race) onSelect(race)
      })

    svg.append('path')
      .datum(topojson.mesh(topo, topo.objects.states, (a, b) => a !== b))
      .attr('fill', 'none')
      .attr('stroke', '#30363d')
      .attr('stroke-width', 1)
      .attr('d', d => pathGenerator(d) || '')
  }, [geoData, raceByState, pathGenerator, onSelect, selectedState])

  useEffect(() => { renderMap() }, [renderMap])

  return (
    <div className="relative w-full h-full select-none">
      <svg
        ref={svgRef}
        viewBox="0 0 960 600"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block"
      />
      {tooltip && (
        <div
          className="absolute pointer-events-none z-50 rounded-lg px-3 py-2 text-sm shadow-xl"
          style={{ left: tooltip.x + 12, top: tooltip.y - 10, background: '#161b22', border: '1px solid #30363d' }}
        >
          {tooltip.text.map((t, i) => (
            <p key={i} className={i === 0 ? 'text-white font-semibold' : 'text-[#8b949e] text-xs mt-0.5'}>
              {t}
            </p>
          ))}
        </div>
      )}

      {/* Legend */}
      <div className="absolute bottom-4 left-4 bg-[#161b22] border border-[#30363d] rounded-lg p-3">
        <p className="text-[#8b949e] text-xs uppercase tracking-wide mb-2">2026 Kalshi Odds</p>
        {[
          { color: '#1a56a0', label: 'D Safe (>70%)' },
          { color: '#3a7fd4', label: 'D Likely (55-70%)' },
          { color: '#f0a500', label: 'Toss-up (<55% each)' },
          { color: '#d43a3a', label: 'R Likely (55-70%)' },
          { color: '#a01a1a', label: 'R Safe (>70%)' },
        ].map(l => (
          <div key={l.label} className="flex items-center gap-2 mb-1">
            <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ background: l.color }} />
            <span className="text-[#8b949e] text-xs">{l.label}</span>
          </div>
        ))}
        <p className="text-[#8b949e] text-xs uppercase tracking-wide mb-2 mt-3">Context</p>
        {[
          { color: '#2563b0', label: '2026 race · party-held, no market' },
          { color: '#2a3f5c', label: 'Not up in 2026 (muted)' },
        ].map(l => (
          <div key={l.label} className="flex items-center gap-2 mb-1">
            <div className="w-3 h-3 rounded-sm flex-shrink-0" style={{ background: l.color }} />
            <span className="text-[#8b949e] text-xs">{l.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
