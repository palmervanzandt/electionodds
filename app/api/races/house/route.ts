import { NextResponse } from 'next/server'
import { getHouseData } from '@/lib/house'

export async function GET() {
  try {
    const data = await getHouseData()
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
