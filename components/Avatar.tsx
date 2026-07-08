'use client'

import { useState } from 'react'

// Official congressional headshots, keyed by bioguide ID. 225x275 is the
// smallest size and is plenty sharp for a small circular avatar.
const PHOTO_BASE = 'https://unitedstates.github.io/images/congress/225x275'

function initials(name: string): string {
  return name.split(' ').filter(Boolean).map(n => n[0]).slice(0, 2).join('').toUpperCase()
}

type Props = {
  name: string
  /** Party (or fallback) color used for the initials chip background. */
  color: string
  /** When present, we show the official photo; otherwise initials. */
  bioguideId?: string
  size?: number
}

// Shows a member's official photo when we have a confident bioguide match,
// and falls back to colored initials when there's no ID or the image 404s at
// runtime — so we never render a broken image.
export default function Avatar({ name, color, bioguideId, size = 36 }: Props) {
  const [failed, setFailed] = useState(false)
  const showPhoto = !!bioguideId && !failed

  return (
    <div
      className="rounded-full flex items-center justify-center text-white font-bold flex-shrink-0 overflow-hidden"
      style={{ width: size, height: size, backgroundColor: color, fontSize: size * 0.4 }}
      aria-label={name}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`${PHOTO_BASE}/${bioguideId}.jpg`}
          alt={name}
          width={size}
          height={size}
          loading="lazy"
          className="w-full h-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initials(name)
      )}
    </div>
  )
}
