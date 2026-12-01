# Fitness Manager

A private, single-person training log and performance-analysis app: activities, maps, fitness & freshness, records,
VO2max and race predictions, training plans, strength and body composition. It has no social features and no
subscription. **Every number is computed from data you upload.** There is no sample or simulated data, and every
estimate names its method and inputs.

## Features

**Activities**
- Upload FIT, GPX and TCX files, including gzipped files and bulk uploads. These come from Garmin, Coros, Wahoo,
  Suunto, Polar, Zwift and Strava exports.
- Import Apple Health / Apple Watch data from the Health app's `export.zip`. The archive is parsed in the browser.
  The import includes:
  - workouts with GPS routes and heart rate
  - running power, cycling power and cadence
  - weight, body fat, resting HR, HRV, VO2max, sleep and calories eaten
- Manual entry, and a strength-workout logger with sets × reps × weight.
- Automatic duplicate detection by start time.

**Activity analysis**
- Map with satellite, terrain and dark layers, plus an animated replay ("flyover").
- Pace, HR, power, cadence, elevation, grade and temperature charts. Hovering a chart moves a marker on the map.
- Splits, device laps, and best efforts from 400 m to 50 K with PR badges.
- Grade-adjusted pace (Minetti 2002), normalized power, power curve and VO2max estimate.
- Heart-rate, power and pace zones.
- Training load, with its source named. Calories, with the method named.
- Aerobic decoupling and efficiency factor.
- Matched activities on the same route.
- Rule-based insights computed only from your data.

**Training**
- Training log with weekly bubbles, and a calendar.
- Fitness & Freshness:
  - CTL, ATL and TSB with a projection
  - training status
  - acute:chronic workload ratio
  - Foster monotony and strain
  - a suggested weekly load range
  - a planner for reaching a target fitness by a date
- Progress charts: weekly, monthly, and year-to-date versus last year.
- Weekly, monthly and yearly goals.

**Performance**
- Personal records, PR progression charts, and the power curve over 42 days, 90 days, 365 days and all time.
- VO2max from four independent methods:
  - HR–speed estimate
  - Apple Watch
  - VDOT
  - the Uth resting-HR ratio
- Race predictions (Daniels VDOT, with Riegel as a cross-check) and Daniels training paces.
- Targets for VO2max, race time, fitness, body weight and lift 1RM. Each gets a trend projection with 95% intervals
  and an estimated date.
- An auto-generated periodised training plan for a goal race. It tracks the distance you actually ran each week.

**Body**
- Trend weight (exponential smoothing).
- HRV and resting-HR status against your own baseline.
- BMR (Mifflin-St Jeor) and daily expenditure. Expenditure is adaptive when you log calories eaten.

**Maps**
- Personal heatmap.
- Route builder with GPX export.
- Personal segments, auto-matched across your history, with a leaderboard.

**Other**
- Gear mileage with replacement reminders.
- Full JSON or CSV export and per-activity GPX export.
- Metric and imperial units, and time-zone-aware weeks.

## Deploy on Vercel

1. Import this repository in Vercel. The framework is detected as Next.js.
2. Add a database: open your project's **Storage** tab, choose **Create Database**, then **Neon (Postgres)**, and
   connect it to all environments.
   - Vercel then sets `DATABASE_URL`, and `DATABASE_URL_UNPOOLED` for migrations.
   - Any PostgreSQL 14+ database also works. Set `DATABASE_URL` yourself under **Settings → Environment Variables**.
3. **Redeploy.** The build runs `scripts/migrate.mjs`, which creates or updates the tables before `next build`.
4. Open the site. The first visit asks you to create the one and only login. After that, the setup page closes
   permanently.

If you deploy before attaching a database, the build still succeeds and the site shows setup instructions until
`DATABASE_URL` exists.

**Tip:** put the database and your Vercel functions in the same region.

## Security

- **Single owner.** Exactly one login exists. A database advisory lock prevents two first-run sign-ups from racing,
  and the setup page refuses once the owner exists.
- **Passwords** are hashed with scrypt (N=2¹⁵, r=8, p=1).
- **Sessions:**
  - random 256-bit tokens; only their SHA-256 hash is stored
  - httpOnly, Secure and SameSite=Lax cookies
  - 30-day sliding expiry
  - "sign out other devices" option
- **Login rate limiting:** 10 failures per 15 minutes, per email and per IP.
- **Requests:** server actions and API routes check the origin, and every input is validated with zod.
- **Headers:** HSTS, `X-Frame-Options: DENY` and `nosniff`. Robots are told not to index the site.

## Methods

| Metric | Method |
| --- | --- |
| Moving time | Speed above a sport-specific threshold; device timer respected |
| Elevation gain | Device total when available; otherwise smoothed altitude with a 2 m dead-band |
| Grade-adjusted pace | Minetti et al. (2002) energy cost of running vs gradient |
| Normalized power / TSS | Coggan: 30 s rolling average, 4th-power mean; TSS = s·NP·IF / (FTP·3600) · 100 |
| HR load | Banister TRIMP per sample, normalised so 1 h at LTHR = 100 (hrTSS) |
| Run load without HR | rTSS from normalized graded pace vs threshold pace |
| No sensors | Session RPE → load per hour table |
| Fitness / fatigue / form | 42-day and 7-day exponentially weighted load; TSB = yesterday's CTL − ATL |
| VO2max (HR method) | ACSM running VO2 at grade-adjusted speed ÷ %HRR on steady 60 s windows (Swain & Leutholtz 1997) |
| VDOT, race times, paces | Daniels & Gilbert oxygen-cost and %VO2max-duration equations |
| Calories | Device → power work → Keytel 2005 (HR) → ACSM equations → 2024 Compendium METs |
| 1RM | Average of Epley and Brzycki (≤10 reps); flagged above 12 reps |
| Max HR estimate | Highest recorded value, or Tanaka (208 − 0.7·age) |
| Trend weight | 10% exponential moving average (Hacker's Diet) |
| Projections | Least-squares trend with 95% prediction intervals; a target date is reported only when the trend is statistically non-zero |

Settings changes (max/resting HR, LTHR, FTP, threshold pace, weight) apply to your whole history immediately. Each
activity stores raw streams plus settings-independent summaries such as HR histograms, NP, NGP and steady-state
windows.

## Apple Watch sync

Today, Apple Watch data comes in through **Upload → Apple Health**, using the `export.zip` from the iPhone Health
app. Apple offers no web API for HealthKit, so continuous background sync needs an iOS companion. A Shortcut or an
app such as Health Auto Export would POST to an ingest endpoint. That is the planned next step, and the
`/api/activities` endpoint already accepts the normalised activity format.

## Development

```bash
cp .env.example .env.local     # point DATABASE_URL at a local Postgres
npm install
npm run db:migrate
npm run dev
```

| Command | Purpose |
| --- | --- |
| `npm test` | Unit tests: analysis engine, parsers, Apple Health import, training plan |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run db:generate` | Create a new SQL migration after editing `src/lib/db/schema.ts` |

The stack is Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Drizzle ORM with postgres.js, Recharts,
Leaflet, and the Garmin FIT SDK.

Map tiles come from CARTO (OpenStreetMap data), OpenTopoMap and Esri World Imagery, each with attribution. For heavy
use, review their terms or switch providers in `src/components/map/RouteMap.tsx`.
