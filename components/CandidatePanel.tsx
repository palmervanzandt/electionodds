'use client'

import { useEffect } from 'react'
import dynamic from 'next/dynamic'
import type { Candidate, Party, Primary } from '@/lib/types'
import ErrorBoundary from './ErrorBoundary'
import Avatar from './Avatar'
import PrimarySection from './PrimarySection'

const OddsChart = dynamic(() => import('./OddsChart'), {
  ssr: false,
  loading: () => (
    <div className="bg-[#161b22] rounded-lg p-3 h-40 flex items-center justify-center text-[#8b949e] text-sm">
      Loading chart…
    </div>
  ),
})

const PARTY_COLOR: Record<Party, string> = { dem: '#4a9eff', rep: '#ff6b6b', ind: '#f0a500' }
const PARTY_LABEL: Record<Party, string> = { dem: 'Democrat', rep: 'Republican', ind: 'Independent' }

// A sitting member shown in the panel's incumbent section. The optional badge
// (Senate only) marks "Up in 2026" vs the next election year.
export type IncumbentRow = {
  name: string
  party: Party
  bioguideId?: string
  highlightBadge?: string // emphasized chip, e.g. "Up in 2026"
  mutedBadge?: string     // subtle chip, e.g. "Next: 2028"
}

// Normalized panel content — the page builds this from a Senate Race or a House
// District so the panel itself is chamber-agnostic (shared across both).
export type PanelData = {
  kicker: string  // "Senate" or "House · ME-1"
  title: string   // "Georgia" or "Maine · District 1"
  hasMarket: boolean
  candidates: Candidate[]
  dem_price?: number
  rep_price?: number
  demTicker?: string
  seriesTicker?: string
  kalshi_url?: string
  noMarketTitle: string
  noMarketBody: string
  // Primaries for this race (already filtered for the settled-dedup rule).
  primaries: Primary[]
  incumbentsLabel?: string
  incumbents: IncumbentRow[]
}

type Props = {
  data: PanelData | null
  onClose: () => void
}

export default function CandidatePanel({ data, onClose }: Props) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const isOpen = data !== null

  return (
    <div
      className="fixed top-0 right-0 h-full z-40 bg-[#161b22] border-l border-[#30363d] overflow-y-auto transition-transform duration-[250ms] ease-in-out"
      style={{ width: 320, transform: isOpen ? 'translateX(0)' : 'translateX(100%)' }}
    >
      {data && (
        <div className="p-5">
          {/* Header */}
          <div className="flex items-start justify-between mb-5">
            <div>
              <p className="text-xs text-[#8b949e] uppercase tracking-widest mb-1">{data.kicker}</p>
              <h2 className="text-white font-bold text-lg leading-tight">{data.title}</h2>
            </div>
            <button
              onClick={onClose}
              className="text-[#8b949e] hover:text-white text-xl leading-none p-1 mt-1"
              aria-label="Close"
            >
              ✕
            </button>
          </div>

          {data.hasMarket ? (
            <>
              {/* Candidates with live odds */}
              <div className="space-y-4 mb-6">
                {data.candidates.map(c => {
                  const color = PARTY_COLOR[c.party]
                  const price = c.party === 'dem' ? data.dem_price : c.party === 'rep' ? data.rep_price : undefined
                  return (
                    <div key={c.name}>
                      <div className="flex items-center gap-3 mb-2">
                        <Avatar name={c.name} color={color} bioguideId={c.bioguideId} size={36} />
                        <div className="min-w-0">
                          <p className="text-white font-semibold text-sm leading-tight truncate">{c.name}</p>
                          <p className="text-xs" style={{ color }}>{PARTY_LABEL[c.party]}</p>
                        </div>
                        {price !== undefined && (
                          <div className="ml-auto text-right flex-shrink-0">
                            <p className="text-white font-bold text-xl">{price.toFixed(1)}%</p>
                          </div>
                        )}
                      </div>
                      {price !== undefined && (
                        <div className="h-1.5 bg-[#21262d] rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${price}%`, backgroundColor: color }}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {/* Odds history chart — isolated in an error boundary so a chart
                  chunk-load or render failure can't blank the whole sidebar. */}
              {data.demTicker && data.seriesTicker && (
                <div className="mb-6">
                  <ErrorBoundary
                    fallback={
                      <div className="bg-[#161b22] rounded-lg p-3 text-[#8b949e] text-xs">
                        Odds history unavailable right now.
                      </div>
                    }
                  >
                    <OddsChart ticker={data.demTicker} series={data.seriesTicker} />
                  </ErrorBoundary>
                </div>
              )}

              {data.kalshi_url && (
                <a
                  href={data.kalshi_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-xs text-[#8b949e] hover:text-[#4a9eff] transition-colors"
                >
                  <span>View on Kalshi</span>
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
                    <path d="M1 9L9 1M9 1H4M9 1V6" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                  </svg>
                </a>
              )}
            </>
          ) : (
            <div
              className="rounded-lg p-3 text-sm"
              style={{ background: 'rgba(139,148,158,0.08)', border: '1px solid #30363d' }}
            >
              <p className="text-white font-medium mb-1">{data.noMarketTitle}</p>
              <p className="text-[#8b949e] text-xs leading-relaxed">{data.noMarketBody}</p>
            </div>
          )}

          {/* Primaries — shared multi-candidate section for both chambers. */}
          <PrimarySection primaries={data.primaries} />

          {/* Incumbent section — "Current Senators" (2) or "Current Representative" (1). */}
          {data.incumbents.length > 0 && (
            <div className="mt-6 pt-5 border-t border-[#30363d]">
              <p className="text-xs text-[#8b949e] uppercase tracking-widest mb-3">{data.incumbentsLabel}</p>
              <div className="space-y-3">
                {data.incumbents.map(m => (
                  <div key={m.bioguideId ?? m.name} className="flex items-center gap-3">
                    <Avatar name={m.name} color={PARTY_COLOR[m.party]} bioguideId={m.bioguideId} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="text-white font-semibold text-sm leading-tight truncate">{m.name}</p>
                      <p className="text-xs" style={{ color: PARTY_COLOR[m.party] }}>{PARTY_LABEL[m.party]}</p>
                    </div>
                    {m.highlightBadge ? (
                      <span
                        className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-wide px-2 py-1 rounded-full"
                        style={{ background: 'rgba(74,158,255,0.15)', color: '#4a9eff' }}
                      >
                        {m.highlightBadge}
                      </span>
                    ) : m.mutedBadge ? (
                      <span className="flex-shrink-0 text-[10px] text-[#8b949e] px-2 py-1 rounded-full border border-[#30363d]">
                        {m.mutedBadge}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
