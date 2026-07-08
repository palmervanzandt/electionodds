import { NextResponse } from 'next/server'
import { getSenateData } from '@/lib/senate'

export async function GET() {
  try {
    const data = await getSenateData()
    // Don't let a degraded (incomplete) snapshot get frozen downstream for the
    // full window — let shared caches revalidate it quickly instead.
    const sMaxAge = data.complete === false ? 30 : 900
    return NextResponse.json(data, {
      headers: {
        'Cache-Control': `public, s-maxage=${sMaxAge}, stale-while-revalidate=60`,
      },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
