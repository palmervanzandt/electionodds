'use client'

export type SummaryCard = {
  label: string
  value: number
  color: string
  bg: string
  sublabel: string
}

type Control = { dem: number; rep: number; url: string }

type Props = {
  control?: Control
  controlLabel: string   // "Senate Control · Kalshi Market"
  controlCaption: string // "Live market odds each party wins Senate control in 2026"
  cards: SummaryCard[]
}

function ControlOdds({ control, label, caption }: { control: Control; label: string; caption: string }) {
  // Normalize so the two shares fill the bar and sum to 100 (raw market quotes
  // needn't, because of the bid/ask spread).
  const total = control.dem + control.rep || 100
  const demW = (control.dem / total) * 100
  const demPct = Math.round(demW)
  const repPct = 100 - demPct

  return (
    <div className="rounded-lg px-4 py-2.5" style={{ background: 'rgba(139,148,158,0.06)', border: '1px solid #30363d' }}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] uppercase tracking-wider text-[#8b949e]">{label}</span>
        <a
          href={control.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-[11px] text-[#8b949e] hover:text-[#4a9eff] transition-colors"
        >
          View on Kalshi
          <svg width="9" height="9" viewBox="0 0 10 10" fill="none">
            <path d="M1 9L9 1M9 1H4M9 1V6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </a>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-[#4a9eff] font-bold text-lg tabular-nums w-20">D {demPct}%</span>
        <div className="relative flex-1 h-5 rounded-full overflow-hidden bg-[#21262d] flex">
          <div className="h-full" style={{ width: `${demW}%`, background: 'linear-gradient(90deg,#1a56a0,#4a9eff)' }} />
          <div className="h-full" style={{ width: `${100 - demW}%`, background: 'linear-gradient(90deg,#ff6b6b,#a01a1a)' }} />
        </div>
        <span className="text-[#ff6b6b] font-bold text-lg tabular-nums w-20 text-right">R {repPct}%</span>
      </div>

      <p className="text-[10px] text-[#484f58] mt-1 text-center">{caption}</p>
    </div>
  )
}

export default function SummaryBar({ control, controlLabel, controlCaption, cards }: Props) {
  return (
    <div className="shrink-0 px-6 py-3 border-t border-[#21262d] flex items-stretch gap-3">
      {control && (
        <div className="flex-1 min-w-0">
          <ControlOdds control={control} label={controlLabel} caption={controlCaption} />
        </div>
      )}

      <div className="grid gap-3 shrink-0" style={{ gridTemplateColumns: `repeat(${cards.length}, minmax(64px, 1fr))` }}>
        {cards.map(c => (
          <div
            key={c.label}
            className="rounded-lg px-4 py-2 text-center flex flex-col justify-center"
            style={{ background: c.bg, border: `1px solid ${c.color}22` }}
          >
            <p className="text-2xl font-bold leading-none" style={{ color: c.color }}>{c.value}</p>
            <p className="text-[11px] text-[#8b949e] mt-1 uppercase tracking-wide">{c.label}</p>
            <p className="text-[10px] text-[#484f58]">{c.sublabel}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
