# armandotfit

> A personal fitness PWA — the AM/PM hypertrophy program, raw-fact workout logging with per-setup memory, computed-at-read progression. Built on [arqavellum](../arqavellum) (public starter shell). Theme: **THE TIMETABLE — the logbook as a Swiss timetable** (`docs/design/DESIGN.md`).

## What armandotfit is

A gym logbook for one to a few serious lifters. You train a fixed 4-day AM/PM full-body hypertrophy split; the app suggests the day's sessions, you log sets in seconds, and progression/streaks/analytics are computed from raw history — never precomputed or stored.

- **Raw facts only** — logging core (`users`, `exercises`, `sessions`, `logged_exercises` with nullable `setup_label` and `load_basis` promoted 2026-12-12 by owner decision — legacy `tags` kept as raw history and never written with content again — and `logged_sets`, where a logged row is a done set), plus `logged_cardio`, `training_partners`, `body_weight_log`, and `music_picks` (unused since 2027-01).
- **Coarse identity + setups** (2026-12-12, owner decision). "Lat Pulldown" is one exercise; underhand grip, rope attachment, which machine — those live in a **setup** (a short free label ≤48 chars + load basis `total` or `per-side`), named once at the rack and picked from your own list after that. Optional authored setup labels ride the program slots (`SplitSlot.setupLabel`), and slots can be pinned from the Program bench (`SetupPinSheet`). Rename and merge live in Settings ("Your setups") as the sole carve-out to immutable history.
- **The program is TypeScript** (`shared/exercises/splits.ts`) — 4 days × AM/PM × 4 slots with programmed sets/reps ranges, plus a one-a-day compression. Never modeled in the database.
- **THE TIMETABLE theme** (`docs/design/`) — one grotesk (Archivo), two inks and one red on flat paper (zero shadows, no gradients, no textures, radius 0). The Board during a live session and the receipt after it share one session timetable grid (stations down, sets across); logging a set raises a full-bleed red rest band; and while a session runs, a pinned live ticker sits under every Desk header instead of a tab bar so the Floor stays one tap away. Light is the default, with Light, Dark, and Auto theme choices in Settings.
- **Offline-resilient** — the live session draft persists locally (a reload or OS kill mid-gym loses nothing) and FINISH while offline queues the save, syncing on reconnect.
- **PWA-first** — installable from the browser (per-route injected manifest/fonts), native export is a consumer extension.
- **Email/password auth**, guard on — history is per-user.

## Quickstart

```bash
bun install
cp .env.local.example .env.local   # Supabase URL + anon key
bunx supabase db push              # applies the migration pairs (greenslate + music_picks)
bun run web                        # → localhost:8081
```

Register → land on the home dashboard → **Start workout** → pick split/day/AM-or-PM → log sets → save. Visit `/dev/premium` (dev only) for the design-system showcase.

After applying migrations, `bun run scripts/verify-live-schema.ts` checks the live project's schema against what the repositories query (read-only).

## The architecture, in 30 seconds

```
Route (app/) → Hook (hooks/) → Service (services/) → Repository (utils/supabase/repositories/) → Supabase
                    ↑
               Zustand store (stores/) for client state
               React Query for server state
```

Session start hydrates the draft **locally** from the program data (no round-trip); save resolves exercise names find-or-create and inserts the session → exercises → sets chain (session row deleted on downstream failure). Progression, streaks, and analytics derive client-side from TWO shared cache entries — the nested history (200 sessions) and the activity log (200 headers) — so the payload rides the wire once, not per screen.

The full 47-pattern constitution lives in `ARCHITECTURE.md`. The 13-audit pre-commit gate is documented in `CLAUDE.md` → "Pre-commit checks".

## Domain shape

| Concern | Where it lives |
|---|---|
| The AM/PM program (slots, Rx, authored setup labels) | `shared/exercises/splits.ts` |
| Exercise catalog (display source, 699 entries: 97 core + 602 imported) | `shared/exercises/data.ts` + `shared/exercises/importedData.ts` |
| Catalog importer (free-exercise-db, public domain) | `scripts/import-exercise-db.ts` |
| Exercise plates (657 monochrome figures) | `public/exercise-plates/` |
| Cardio station registry (fields, steps, formats) | `shared/exercises/cardio.ts` |
| Cardio rows (`logged_cardio`) | migration `20270326000000_logged_cardio.sql` |
| Active session state (draft, setups, set CRUD — persisted) | `stores/workoutStore.ts` |
| Offline session-save queue | `services/sessionSaveQueue.ts` |
| Logging write/read paths | `WorkoutRepository` + `workoutService` + `hooks/mutations/useLogWorkout.ts` |
| Setup plan, load basis, progression, streaks, analytics, charts (computed at read) | `services/{setupPlan,loadBasis,progressionEngine,progressionService,analyticsService,chartData}.ts` |
| Day-of-split + rest-day picker logic | `constants/workoutSplits.ts` |
| Schema (logging core + cardio + partners + bodyweight + setup model; music_picks kept, unused) | `supabase/migrations/` (incl. `20270502000000_setup_model.sql`) |

## Routes

| Route | Role |
|---|---|
| `/` | Home — the day's prescription (weight × rep range), the week bars, index rows to Desk destinations (with the live ticker pinned under every Desk header while a session runs, instead of a tab bar), and recent sessions |
| `/split-selection` | Pick split (one-a-day / AM-PM), day tiles, and AM/PM → start session |
| `/workout-detail` | The Floor (live session with one-field logger, full-bleed red rest band, and the Board as a session timetable grid) or the Receipt (read-only `?id=` on the same session timetable grid) |
| `/program` | The program — day chapters with morning and evening tables, Rx, and setup pins |
| `/exercise-database`, `/exercise-detail` | The library (plain-word search and full zone names) + spec sheet (still two-frame plate, per-setup trajectory, number to beat) |
| `/progression` | Progress — streak in ink, per-setup bests, PR timeline |
| `/analytics` | Analytics — ranked muscle-share bars, per-setup top-lift trends, weekly volume, the lifetime calendar, bodyweight trend (7/30/90 ranges) |
| `/login`, `/register`, `/forgot-password`, `/settings` | Shell auth + preferences. `/settings` is a page of grouped rows (Training, Partner, Your setups, Appearance); a one-line setting is a control on its own row (program Upper focus/Lower focus, rest days, deload week, theme Light/Dark/Auto, weight unit kg/lb); a screen row opens one screen: `/settings/body-weight`, `/settings/partner`, `/settings/setups` (Your setups rename/merge) |
| `/dev/premium` | Design-system showcase (dev only) |

## Plate hosting (TEMPORARY static project — see docs/architecture/plate-hosting.md)

The 1,354 exercise-plate JPEGs (61 MB) currently live in their own
static Vercel project — `armandotfit-plates` — deployed ONCE (`bun
run plates:deploy-static`). **This is a workaround, not the plan**:
the Blob store was paused (a one-time bulk upload tripped the Hobby
advanced-operations cap — total 403s for 30 days), so the plates ride
a deployment with no operations meter. The full why + the runbook to
return to Blob (~2026-10-24, when the ops window drains) live in
`docs/architecture/plate-hosting.md`.

- **Wire:** `EXPO_PUBLIC_PLATE_BASE` on the Vercel project (Production) =
  `https://armandotfit-plates.vercel.app` (the PRODUCTION alias —
  deployment URLs sit behind SSO protection). The deploy build strips
  `dist/exercise-plates` ONLY when this is set — no env, no strip,
  plates ship locally as before.
- **Local dev:** no env needed — `shared/exercises/plateUrl.ts` falls back to
  the root-relative path served from `public/`.

## Reference docs

| Doc | What it owns |
|---|---|
| `CLAUDE.md` | Repo operating context (invariants, 13-audit gate, shell-sync procedure). Auto-loads. |
| `ARCHITECTURE.md` | The 47-pattern constitution. |
| `docs/OWNERSHIP.md` | Claim-type → canonical-owner map. |
| `docs/design/` | The design system of record (`DESIGN.md`, `design.json`, `README.md`) — THE TIMETABLE. |
| `docs/architecture/exercise-logging-governance.md` | Identity test, setup model, plan derivation, rename/merge. |
| `docs/architecture/mobile-premium-design-system.md` | The MobilePremium kit. |
| `docs/architecture/pwa-installability.md` | PWA delivery contract. |

## Stack

Expo SDK ~54 (web static export) · React Native 0.81 · React 19 · TypeScript strict · Expo Router · Reanimated ~4.1 · Supabase JS ^2.79 · Zustand ^5 + React Query ^5 · Bun · tests under `__tests__/` (run with `bun run test:run`)

## License

MIT.
