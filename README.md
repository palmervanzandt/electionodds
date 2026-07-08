# ElectionOdds — Combined House & Senate (2026)

A single dashboard of live Kalshi prediction-market odds for both the 2026 U.S.
**Senate** and **House** races, with a chamber toggle. Built from the shared core
of the two standalone apps (`electionodds`, `electionodds-house`).

## Getting started

```bash
npm install
npm run dev   # http://localhost:3000
```

Requires a `.env.local` (gitignored — never committed) with Kalshi API creds:

```
KALSHI_KEY_ID=...
KALSHI_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY----- ... -----END RSA PRIVATE KEY-----"
KALSHI_BASE_URL=https://api.elections.kalshi.com/trade-api/v2
```

## Architecture

- **Shared infrastructure** (`lib/kalshi.ts`): RSA-PSS request signing, a
  bounded-retry rate-limit-safe signed fetch, a concurrency-limited fan-out
  (`mapPool`), and the odds-history candlesticks reader. Shared UI: candidate
  panel, odds chart, balance-of-power header, summary bar, avatar.
- **Senate** (`lib/senate.ts`, `/api/races/senate`): dynamic 2026 market
  discovery with a KX-series fallback, incumbents from legislators-current.json,
  the 50-state map (`public/states.json`).
- **House** (`lib/house.ts`, `/api/races/house`): dynamic `KXHOUSERACE` +
  legacy market discovery, representatives data, the 435-district map
  (`public/districts.json`). Prices match Kalshi (last-traded), normalized only
  for the lean signal.
- **Toggle** (`app/page.tsx`): the Senate/House tab swaps the map, data source,
  balance header (100/51 vs 435/218), and summary counts. The candidate panel,
  odds chart, colors, and dark theme are shared.

No fabricated data: candidate names come only from Kalshi, incumbents only from
the official congressional roster, and photos only where matched by bioguide ID.
