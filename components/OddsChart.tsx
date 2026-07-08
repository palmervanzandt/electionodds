'use client'

import { useEffect, useState } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from 'chart.js'
import { Line } from 'react-chartjs-2'
import type { OddsPoint } from '@/lib/types'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend)

type Props = {
  ticker: string
  series: string
  // Optional relabeling/recoloring. Defaults keep the general-election D-vs-R
  // look; primaries pass the candidate name vs "Field" with the party color.
  yesLabel?: string
  noLabel?: string
  yesColor?: string
  noColor?: string
}

const RANGES = [
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: '90d', days: 90 },
]

export default function OddsChart({
  ticker,
  series,
  yesLabel = 'Dem %',
  noLabel = 'Rep %',
  yesColor = '#4a9eff',
  noColor = '#ff6b6b',
}: Props) {
  const [range, setRange] = useState(30)
  const [data, setData] = useState<OddsPoint[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    fetch(`/api/odds-history/${ticker}?days=${range}&series=${encodeURIComponent(series)}`)
      .then(r => r.json())
      .then((d: unknown) => {
        // API returns OddsPoint[] on success, { error } on failure
        setData(Array.isArray(d) ? (d as OddsPoint[]) : [])
        setLoading(false)
      })
      .catch(() => { setData([]); setLoading(false) })
  }, [ticker, series, range])

  const points = Array.isArray(data) ? data : []
  const labels = points.map(d => {
    const [, m, day] = d.date.split('-')
    return `${m}/${day}`
  })

  const chartData = {
    labels,
    datasets: [
      {
        label: yesLabel,
        data: points.map(d => d.dem_price),
        borderColor: yesColor,
        backgroundColor: yesColor + '1a',
        borderWidth: 2,
        pointRadius: 0,
        tension: 0.3,
      },
      {
        label: noLabel,
        data: points.map(d => d.rep_price),
        borderColor: noColor,
        backgroundColor: noColor + '1a',
        borderWidth: 2,
        pointRadius: 0,
        tension: 0.3,
      },
    ],
  }

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        labels: { color: '#8b949e', boxWidth: 12, font: { size: 11 } },
      },
      tooltip: {
        backgroundColor: '#21262d',
        borderColor: '#30363d',
        borderWidth: 1,
        titleColor: '#e6edf3',
        bodyColor: '#8b949e',
        callbacks: {
          label: (ctx: { dataset: { label?: string }; parsed: { y: number } }) =>
            `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)}%`,
        },
      },
    },
    scales: {
      x: {
        ticks: { color: '#8b949e', maxTicksLimit: 6, font: { size: 10 } },
        grid: { display: false },
        border: { color: '#30363d' },
      },
      y: {
        ticks: {
          color: '#8b949e',
          font: { size: 10 },
          callback: (v: number | string) => `${v}%`,
        },
        grid: { color: 'rgba(48,54,61,0.5)' },
        border: { display: false },
        min: 0,
        max: 100,
      },
    },
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-[#8b949e] uppercase tracking-wide">Odds History</span>
        <div className="flex gap-1">
          {RANGES.map(r => (
            <button
              key={r.days}
              onClick={() => setRange(r.days)}
              className={`px-2 py-0.5 rounded text-xs font-medium transition-colors ${
                range === r.days
                  ? 'bg-[#1f6feb] text-white'
                  : 'text-[#8b949e] hover:text-white hover:bg-[#21262d]'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>
      <div className="bg-[#161b22] rounded-lg p-3" style={{ height: 160 }}>
        {loading ? (
          <div className="h-full flex items-center justify-center text-[#8b949e] text-sm">
            Loading…
          </div>
        ) : (
          <Line data={chartData} options={options as Parameters<typeof Line>[0]['options']} />
        )}
      </div>
    </div>
  )
}
