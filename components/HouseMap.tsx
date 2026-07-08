'use client'

import { useEffect, useRef, useMemo, useState, useCallback } from 'react'
import * as d3 from 'd3'
import * as topojson from 'topojson-client'
import type { District, Party } from '@/lib/types'

type Props = {
  districts: District[]
  onSelect: (district: District) => void
  selectedCode: string | null
}

type Tooltip = { x: number; y: number; text: string[] } | null

const PARTY_SHORT: Record<Party, string> = { dem: 'D', rep: 'R', ind: 'I' }

// Normalized Dem win probability (0-100) from the two raw per-side prices, which
// needn't sum to 100. Used only for the single "who leads" color/label signal;
// the panel shows the raw Kalshi prices.
function normalizedDem(dem: number, rep: number): number {
  const total = dem + rep || 100
  return (dem / total) * 100
}

// Same color scheme as the Senate map. Classify by the normalized lean so a
// thin one-sided market doesn't read as a false toss-up.
function districtColor(d: District): string {
  if (d.status !== 'kalshi') return '#21262d' // no market → grey
  const pDem = normalizedDem(d.dem_price ?? 50, d.rep_price ?? 50)
  if (pDem >= 70) return '#1a56a0' // D safe
  if (pDem >= 55) return '#3a7fd4' // D likely
  if (pDem <= 30) return '#a01a1a' // R safe
  if (pDem <= 45) return '#d43a3a' // R likely
  return '#f0a500'                 // toss-up
}

function tooltipLines(d: District): string[] {
  const title = `${d.state}-${d.cd}`
  if (d.status === 'kalshi') {
    const dem = d.dem_price ?? 0
    const rep = d.rep_price ?? 0
    const pDem = normalizedDem(dem, rep)
    const lead = pDem >= 50 ? 'D' : 'R'
    const pct = lead === 'D' ? dem : rep // raw Kalshi price for the leader
    const label = pDem >= 70 || pDem <= 30 ? `${lead} Safe` : pDem >= 55 || pDem <= 45 ? `${lead} Likely` : 'Toss-up'
    return [title, `${label} · Kalshi ${lead} ${pct.toFixed(0)}%`]
  }
  const inc = d.representative
  return [title, inc ? `No market · ${inc.name} (${PARTY_SHORT[inc.party]})` : 'No Kalshi market']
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

// Geometry feature → canonical district code ("CA-47" / "WY-AL"), matching the
// keys produced server-side from Kalshi titles and the rep roster.
function featureCode(props: { STATEFP?: string; CD119FP?: string }): string | null {
  const st = FIPS_TO_STATE[props.STATEFP ?? '']
  if (!st) return null
  const cd = props.CD119FP ?? ''
  if (cd === '00') return `${st}-AL`
  return `${st}-${parseInt(cd, 10)}`
}

export default function HouseMap({ districts, onSelect, selectedCode }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [tooltip, setTooltip] = useState<Tooltip>(null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [geoData, setGeoData] = useState<any>(null)
  const [dims, setDims] = useState({ w: 800, h: 500 })

  useEffect(() => {
    const obs = new ResizeObserver(entries => {
      for (const e of entries) {
        const { width, height } = e.contentRect
        // Fit the projection to the actual available box (both dimensions), so
        // the map fills leftover vertical space without overflowing the page.
        if (width > 0 && height > 0) setDims({ w: Math.round(width), h: Math.round(height) })
      }
    })
    if (containerRef.current) obs.observe(containerRef.current)
    return () => obs.disconnect()
  }, [])

  // District boundaries shipped locally — no runtime CDN fetch.
  useEffect(() => {
    fetch('/districts.json')
      .then(r => r.json())
      .then(setGeoData)
  }, [])

  const districtByCode = useMemo(() => {
    const m = new globalThis.Map<string, District>()
    for (const d of districts) m.set(d.code, d)
    return m
  }, [districts])

  const renderMap = useCallback(() => {
    if (!geoData || !svgRef.current) return
    const svg = d3.select(svgRef.current)
    svg.selectAll('*').remove()

    const obj = geoData.objects.districts
    const fc = topojson.feature(geoData, obj)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const features = (fc as any).features as any[]

    const projection = d3.geoAlbersUsa().fitSize([dims.w, dims.h], fc as d3.GeoPermissibleObjects)
    const pathGenerator = d3.geoPath(projection)

    // Synthesize a minimal no-market district when geometry has no data entry
    // (rare vacancy with neither a market nor a current rep).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dForFeature = (f: any): District | undefined => {
      const code = featureCode(f.properties)
      if (!code) return undefined
      const known = districtByCode.get(code)
      if (known) return known
      const [state, cd] = code.split('-')
      return { code, state, cd, status: 'no-market', candidates: [] }
    }

    svg.selectAll('path.district')
      .data(features)
      .join('path')
      .attr('class', 'district')
      .attr('data-code', d => featureCode(d.properties) ?? '')
      .attr('d', d => pathGenerator(d) || '')
      .attr('fill', d => {
        const dist = dForFeature(d)
        return dist ? districtColor(dist) : '#21262d'
      })
      .attr('stroke', '#0d1117')
      .attr('stroke-width', 0.3)
      .style('cursor', 'pointer')
      .style('opacity', d => {
        if (!selectedCode) return 1
        return featureCode(d.properties) === selectedCode ? 1 : 0.45
      })
      .on('mousemove', (event, d) => {
        const dist = dForFeature(d)
        if (!dist) return
        const rect = svgRef.current!.getBoundingClientRect()
        setTooltip({
          x: event.clientX - rect.left,
          y: event.clientY - rect.top,
          text: tooltipLines(dist),
        })
      })
      .on('mouseleave', () => setTooltip(null))
      .on('click', (_, d) => {
        const dist = dForFeature(d)
        if (dist) onSelect(dist)
      })

    // State outlines (heavier) on top of the thin district borders.
    svg.append('path')
      .datum(topojson.mesh(geoData, obj, (a, b) =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (a as any).properties.STATEFP !== (b as any).properties.STATEFP))
      .attr('fill', 'none')
      .attr('stroke', '#30363d')
      .attr('stroke-width', 0.8)
      .attr('d', d => pathGenerator(d) || '')
  }, [geoData, districtByCode, dims, onSelect, selectedCode])

  useEffect(() => { renderMap() }, [renderMap])

  return (
    <div ref={containerRef} className="relative w-full h-full select-none">
      <svg
        ref={svgRef}
        width={dims.w}
        height={dims.h}
        className="block"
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
          { color: '#21262d', label: 'No Kalshi market' },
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
