import { NextResponse } from 'next/server'
import { getPrimaries } from '@/lib/primaries'
import type { Chamber } from '@/lib/types'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ chamber: string }> }
) {
  try {
    const { chamber } = await params
    if (chamber !== 'senate' && chamber !== 'house') {
      return NextResponse.json({ error: 'unknown chamber' }, { status: 404 })
    }
    const data = await getPrimaries(chamber as Chamber)
    const sMaxAge = data.complete === false ? 30 : 900
    return NextResponse.json(data, {
      headers: { 'Cache-Control': `public, s-maxage=${sMaxAge}, stale-while-revalidate=60` },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
