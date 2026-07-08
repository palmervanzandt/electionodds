'use client'

import type { SenateProjection, HouseProjection } from '@/lib/types'

type Props =
  | { chamber: 'senate'; projection: SenateProjection }
  | { chamber: 'house'; projection: HouseProjection }

// Shared balance-of-power header. Swaps between the Senate (100 seats, majority
// 51, independents caucus with Democrats) and House (435 seats, majority 218,
// with a toss-up band) layouts based on chamber.
export default function BalanceBar(props: Props) {
  if (props.chamber === 'senate') return <SenateBalance projection={props.projection} />
  return <HouseBalance projection={props.projection} />
}

function SenateBalance({ projection }: { projection: SenateProjection }) {
  const { dem, rep, ind } = projection
  // Both current independents caucus with the Democrats.
  const demSide = dem + ind
  const repSide = rep
  const total = demSide + repSide || 100
  const demPct = (demSide / total) * 100

  const demLeads = demSide > repSide
  const tied = demSide === repSide

  return (
    <div className="px-6 py-3 border-b border-[#21262d] bg-[#0d1117]">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] uppercase tracking-wider text-[#8b949e]">Projected Senate Balance</span>
        <span className="text-[11px] text-[#484f58]">Projection · current Kalshi odds + existing seats</span>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-[#4a9eff] font-bold text-lg tabular-nums w-14">D {demSide}</span>
        <div className="relative flex-1 h-5 rounded-full overflow-hidden bg-[#21262d]">
          <div className="absolute left-0 top-0 h-full transition-all duration-500" style={{ width: `${demPct}%`, background: 'linear-gradient(90deg,#1a56a0,#4a9eff)' }} />
          <div className="absolute right-0 top-0 h-full transition-all duration-500" style={{ width: `${100 - demPct}%`, background: 'linear-gradient(90deg,#ff6b6b,#a01a1a)' }} />
          <div className="absolute top-0 h-full w-px bg-white/80 z-10" style={{ left: '50%' }} />
          <div className="absolute -top-0.5 z-10 text-[9px] text-white/90 font-medium" style={{ left: '50%', transform: 'translateX(-50%)' }}>▾</div>
        </div>
        <span className="text-[#ff6b6b] font-bold text-lg tabular-nums w-14 text-right">R {repSide}</span>
      </div>

      <p className="text-[11px] text-[#484f58] mt-1 text-center">
        {tied
          ? '50–50 — tie broken by the Vice President'
          : `${demLeads ? 'Democratic' : 'Republican'} caucus projected to hold the majority` +
            (ind > 0 ? ` · includes ${ind} independent${ind > 1 ? 's' : ''} caucusing with Democrats` : '')}
      </p>
    </div>
  )
}

const TOTAL_HOUSE = 435
const HOUSE_MAJORITY = 218

function HouseBalance({ projection }: { projection: HouseProjection }) {
  const { dem, rep, tossup } = projection
  const total = dem + rep + tossup || TOTAL_HOUSE
  const demPct = (dem / total) * 100
  const repPct = (rep / total) * 100
  const tossupPct = (tossup / total) * 100
  const majorityPct = (HOUSE_MAJORITY / TOTAL_HOUSE) * 100

  const demLeads = dem > rep
  const lead = Math.abs(dem - rep)

  return (
    <div className="px-6 py-3 border-b border-[#21262d] bg-[#0d1117]">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] uppercase tracking-wider text-[#8b949e]">Projected House Balance</span>
        <span className="text-[11px] text-[#484f58]">Favored by current Kalshi odds</span>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-[#4a9eff] font-bold text-lg tabular-nums w-14">D {dem}</span>
        <div className="relative flex-1 h-5 rounded-full overflow-hidden bg-[#21262d] flex">
          <div className="h-full transition-all duration-500" style={{ width: `${demPct}%`, background: 'linear-gradient(90deg,#1a56a0,#4a9eff)' }} />
          <div className="h-full transition-all duration-500" style={{ width: `${tossupPct}%`, background: '#f0a500' }} />
          <div className="h-full transition-all duration-500" style={{ width: `${repPct}%`, background: 'linear-gradient(90deg,#ff6b6b,#a01a1a)' }} />
          <div className="absolute top-0 h-full w-px bg-white/80 z-10" style={{ left: `${majorityPct}%` }} />
          <div className="absolute -top-0.5 z-10 text-[9px] text-white/90 font-medium" style={{ left: `${majorityPct}%`, transform: 'translateX(-50%)' }}>▾</div>
        </div>
        <span className="text-[#ff6b6b] font-bold text-lg tabular-nums w-14 text-right">R {rep}</span>
      </div>

      <p className="text-[11px] text-[#484f58] mt-1 text-center">
        {tossup > 0 ? `${tossup} toss-up${tossup > 1 ? 's' : ''} · ` : ''}
        {lead === 0
          ? 'Tied among favored seats'
          : `${demLeads ? 'Democrats' : 'Republicans'} favored in ${lead} more seat${lead > 1 ? 's' : ''} · 218 needed for control`}
      </p>
    </div>
  )
}
