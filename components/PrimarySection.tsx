'use client'

import dynamic from 'next/dynamic'
import type { Primary, PrimaryParty } from '@/lib/types'
import ErrorBoundary from './ErrorBoundary'
import Avatar from './Avatar'

const OddsChart = dynamic(() => import('./OddsChart'), {
  ssr: false,
  loading: () => (
    <div className="bg-[#161b22] rounded-lg p-3 h-40 flex items-center justify-center text-[#8b949e] text-sm">
      Loading chart…
    </div>
  ),
})

const PARTY_COLOR: Record<PrimaryParty, string> = { dem: '#4a9eff', rep: '#ff6b6b', other: '#f0a500' }
const MAX_ROWS = 6

function PrimaryBlock({ primary }: { primary: Primary }) {
  const color = PARTY_COLOR[primary.party]
  const settled = primary.status === 'settled'
  const shown = primary.candidates.slice(0, MAX_ROWS)
  const extra = primary.candidates.length - shown.length
  const front = primary.candidates[0]

  return (
    <div className="mb-5 last:mb-0">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-semibold" style={{ color }}>{primary.label}</span>
        <span
          className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
          style={
            settled
              ? { background: 'rgba(63,185,80,0.15)', color: '#3fb950' }
              : { background: 'rgba(139,148,158,0.15)', color: '#8b949e' }
          }
        >
          {settled ? 'Result' : 'Open'}
        </span>
      </div>

      <div className="space-y-2">
        {shown.map(c => (
          <div key={c.ticker}>
            <div className="flex items-center gap-2.5 mb-1">
              <Avatar name={c.name} color={color} bioguideId={c.bioguideId} size={26} />
              <p className="text-white text-sm leading-tight truncate flex-1 min-w-0">
                {c.name}
                {settled && c.winner && (
                  <span className="ml-1.5 text-[10px] font-semibold uppercase" style={{ color: '#3fb950' }}>✓ Won</span>
                )}
              </p>
              <span className="text-white font-semibold text-sm tabular-nums flex-shrink-0">{c.price.toFixed(1)}%</span>
            </div>
            <div className="h-1 bg-[#21262d] rounded-full overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${c.price}%`, backgroundColor: color, opacity: settled && !c.winner ? 0.45 : 1 }} />
            </div>
          </div>
        ))}
        {extra > 0 && <p className="text-[11px] text-[#484f58]">+{extra} more candidate{extra > 1 ? 's' : ''}</p>}
      </div>

      {/* Reuse the 30-day odds chart for the frontrunner of an open primary. */}
      {!settled && front && (
        <div className="mt-3">
          <ErrorBoundary fallback={<div className="bg-[#161b22] rounded-lg p-3 text-[#8b949e] text-xs">Odds history unavailable.</div>}>
            <OddsChart
              ticker={front.ticker}
              series={primary.seriesTicker}
              yesLabel={front.name}
              noLabel="Field"
              yesColor={color}
              noColor="#8b949e"
            />
          </ErrorBoundary>
        </div>
      )}

      {primary.kalshi_url && (
        <a
          href={primary.kalshi_url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-[11px] text-[#8b949e] hover:text-[#4a9eff] transition-colors"
        >
          View on Kalshi
          <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
            <path d="M1 9L9 1M9 1H4M9 1V6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </a>
      )}
    </div>
  )
}

export default function PrimarySection({ primaries }: { primaries: Primary[] }) {
  return (
    <div className="mt-6 pt-5 border-t border-[#30363d]">
      <p className="text-xs text-[#8b949e] uppercase tracking-widest mb-3">Primaries</p>
      {primaries.length === 0 ? (
        <p className="text-[#8b949e] text-xs leading-relaxed">No Kalshi primary market for this race.</p>
      ) : (
        primaries.map(p => <PrimaryBlock key={`${p.party}:${p.eventTicker}`} primary={p} />)
      )}
    </div>
  )
}
