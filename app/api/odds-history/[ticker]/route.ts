import { NextResponse } from 'next/server'
import { getOddsHistory } from '@/lib/kalshi'

export async function GET(
  req: Request,
  { params }: { params: Promise<{ ticker: string }> }
) {
  try {
    const { ticker } = await params
    const { searchParams } = new URL(req.url)
    const days = parseInt(searchParams.get('days') || '30', 10)
    // `ticker` is the actual Dem market ticker (e.g. SENATEGA-26-D /
    // KXHOUSERACE-CA47-26-D / KXHOUSENC11-26-DEM). `series` is the market's real
    // series, which can't always be derived by slicing the ticker.
    const series = searchParams.get('series') || ticker.replace(/-\d{2}(-[A-Z]+)?$/, '')
    const history = await getOddsHistory(ticker, series, days)
    return NextResponse.json(history, {
      headers: { 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=60' },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
