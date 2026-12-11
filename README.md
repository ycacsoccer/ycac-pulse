# YC&AC Pulse Stats

The **YC&AC Official Soccer Top Team** site — fixtures, results, squad statistics, player profiles
and coach tools. Static HTML/CSS/JS on GitHub Pages; **data backend: Supabase (Postgres)**.
Live at https://ycacsoccer.github.io/ycac-pulse/

## Status: complete — all phases done

| Phase | What | Status |
|---|---|---|
| 0 | Supabase schema + RLS (`supabase/migrations/0001_init.sql`) | done — applied to the live project, RLS verified |
| 1 | `migrate-from-sheets.cjs` (one-time import) | done — original import complete; live snapshot now **40 players / 13 matches / 165 appearances / 42 goals / 60 signups / 70 saved-squad rows** after the Oct 17 + Oct 31 fixtures, verified by `node verify-import.cjs` |
| 2 | `stats.js` metrics/tier engine | done — verified by `node verify-stats.cjs` |
| 3 | `i18n.js` + EN/JA/ZH-CN selector, retrofitted on index + squad-picker | done — verified by `node verify-i18n.cjs` |
| 4 | Auth (`auth.js`, `data.js`, `login.html`) | done — normal pages public, one password-only coach login for private tools; legacy team RLS stays read-only with no UI; verified by `node verify-auth.cjs` |
| 5 | Coach dashboard `coach.html` (coach login) | done — tier board, next fixture + signups, coverage matrix, flags + clear Admin/Picker/Team actions; verified by `node verify-coach.cjs` |
| 6 | Profiles `players.html` / `player.html` + photo upload | done — public grid with position/tier/name filters, detail with stats split + history + goals, coach-only photo upload; verified by `node verify-profiles.cjs` (21/21) |
| 7 | Admin tool `admin.html` (coach login) | done — players CRUD + photo, fixtures/results + tap-a-squad lineup + goals/assists, signups entry, match notes, team content, JSON backup; verified by `node verify-admin.cjs` (38/38) |
| 8 | Match detail `match.html?id=` | done — public fixture/result, lineup with photos, scorers/assists; signups + coach review load only for a verified coach; linked from index and player history/goals; verified by `node verify-match.cjs` |
| 9 | Team page `team.html` (coach login) | done — renders admin-edited `team_content` (guidelines, coach instructions, club info) exactly as written; verified by `node verify-team.cjs` |
| 10 | Public index revamp `index.html` (TML-first) | done — Supabase via `data.js` (gviz gone), stable-squad chips from `stats.js`, friendlies folded, photos + TML summary first in attendance, results/fixtures link to match review; verified by `node verify-index.cjs` (24/24) |
| 11 | Squad picker rewire `squad-picker.html` (coach login) | done — Supabase via `data.js` (Apps Script endpoint + gviz gone), photos on roster cards, core-weighted "Suggest squad" from `stats.js`, save to `saved_squads` (deactivate-then-insert keeps one active group); verified by `node verify-picker.cjs` |
| 12 | Cleanup | done — dead duplicate defs removed from `squad-picker.js`, `verify-stats.cjs` rewired to Supabase (gviz gone from the suite), `.xlsx` generators + workbooks deleted, orphan picker i18n keys pruned, README data-source section rewritten |
| 13 | Position diagrams (`positionmap.js`) | done — `secondary_positions` seeded for all 33 outfield players (keepers none), SVG pitch (best ★ + capable dots) on every profile; verified by `node verify-profiles.cjs` |
| 14 | Performance charts + attendance split (`charts.js`) | done — hand-rolled SVG trend charts (goals for/against along the timeline, W/D-L chips) + scorer bars in TML/friendly panels; availability table replaced by a TML attendance table + friendly fold; fixed the pre-existing `match.match_id` attendance bug; verified by `node verify-index.cjs` + `node verify-render.cjs` |
| 15 | Injury tracking (`supabase/migrations/0002_injuries.sql`) | done — applied to the live project, public squad-status panel + badges on grid/profile/dashboard, admin **Injuries** tab (in backups); verified by `node verify-injuries.cjs` (31/31) |
| 16 | Docs refresh | done — README/PLAN current; full 13-verifier suite green |
| 17 | Chart & card round 2 | done — diverging goals chart (for above zero, against below), KPI rate strips (goals/game, conceded/game, win %, attendance/game), player cards with TML + friendly percentages, profile hero stat tiles + performance timeline with every match incl. absences; verified by `node verify-profile-render.cjs` (14 verifiers total) |
| 18 | Player list round 2 | done — player grid grouped into position sections (GK/DF/MF/AT); "Tier" renamed **Selection group** and the four bands named by appearance frequency only (**Plays often / Plays sometimes / Plays occasionally / Not yet played**) with a tactics/availability explainer — no ability or hierarchy wording; 329 i18n keys ×3 |
| 19 | Profile goal-badge fix | done — profile goal rows are badged TML/FND from the match's competition (the goals query was missing `competition`, so every friendly goal read TML); guarded by `verify-profile-render.cjs` + `verify-profiles.cjs` |
| 20 | Coach position editor | done — on a player profile a coach taps a slot on the pitch diagram to set the **best position** or toggle **can-play** positions (mode switch, Save/Cancel, keyboard-operable slots); coach-only UI, writes still RLS-gated by `is_coach()` with a 0-row save guard; 335 i18n keys ×3; covered by `verify-profiles.cjs` + `verify-profile-render.cjs` |
| 21 | Attendance leaves the site | done — index attendance tables + search box, the attendance/game KPI tile, the cards' TML/FND appearance-% cells and the profile hero/stats attendance rows are gone (appearances still power results, timelines and selection groups; the coach dashboard keeps its own `%` column); 327 i18n keys ×3; guarded by `verify-index.cjs`, `verify-render.cjs`, `verify-profiles.cjs`, `verify-profile-render.cjs` |
| 22 | Test automation + deploy gate | done — one entry point (`npm run verify` = syntax → unit → verifiers → Playwright E2E), husky pre-commit runs the fast gates, GitHub Actions runs the same verify **before** building the Pages artifact (a red run blocks the publish) and smoke-tests the deployed site against `build-info.json`; 27 `node --test` unit tests close the "no frontend unit tests" gap; found + fixed a 320px fixture-card overflow |
| 23 | Presentation & layout rework | done — matchday-first hero (`#matchday`: next fixture + sign-ups or the last result with a W/D/L badge), one **segmented stat band** replacing the two scorelines (record/GF/GA/**GD**/**win rate**/CS across TML · Friendly · All, no reload), **bento grid** (fixtures + results lead, injuries de-emphasised last), result badges + competition chips, denser player cards, tabular numerals / zebra + sticky profile stats table / focus + reduced-motion polish; fixed three cascade bugs (coach `.fixture-card` rules → navy-on-navy public fixture text, bare `.match-score` gold → gold scores on index, "1 goals"); 333 i18n keys ×3; E2E extended to **26 tests** (segment switch, matchday hero, fixture-colour regression, singular "1 goal") |
| 24 | Data wave | done — **form guide + current streak** in the stat band (last-five W/D/L pills + "Won 1 in a row"-style readout, repainted by the active lens), **assists** as gold bars beside the scorers in both performance panels, **goal-timing histogram** (seven 15-min buckets from `goals.minute`, 90+ stoppage column) and the **season trajectory curve** (cumulative GD vs a zero baseline, signed end value) in two new bento cells (`b-trajectory` 7 + `b-timing` 5); `charts.js` gains pure `timingBucket`/`timingSVG`/`trajectorySVG` (+3 unit tests → **30**), 9 new keys ×3 (**342 total**); `verify-index` gains live ground truth (trajectory ends on cumulative GD, histogram counts every datable goal once), `verify-render` gains form/streak/assist checks, E2E extended to **28 tests** (form + streak per lens, assists 5/2, seven buckets, trajectory +2); live goals carry no `minute`/`assist_id` yet — the admin's existing per-goal fields light the modules up as data is entered |
| 25 | Standings | done — the **TML Division 3 table** on the dashboard: all ten clubs (P/W/D/L/GF/GA/GD/Pts) in a full-width bento cell under the results row with **YC&AC Pulse highlighted** (pale-gold row + gold rule, published 4th place); source is a hand-maintained `standings.js` (`cross-fixtures aren't in our database — our own results are`, GD derived from gf − ga so it can't drift); nav "Standings" jumps to the on-page table and the panel links to the official table; real `<table>` (the old "zero tables" guard — an attendance proxy — retargeted to "exactly one: the standings"), inner horizontal scroll keeps 320/390 overflow-free; 12 new keys ×3 (**354 total** — column headers localised in JA/ZH), +4 unit tests (**34**), verify-index/render gained wiring + highlight checks, E2E **29 tests** (data-driven rows, `.is-us` computed background, derived GD, nav anchor) |
| 26 | Player data + simpler access | done — player cards and profile hero now split **TML / Friendly** apps, **appearance rate**, goals and assists (detailed table remains TML/Friendly/All, gains the rate row and fits at 320px without scrolling; stats move before the position diagram); public nav reduced to Fixtures / Standings / Players / Schedule and hero reduced to two actions; match pages are public for fixture/result, lineup, scorers and assists, but signups + coach notes load only for verified coaches; the old player/team login card is gone — one coach login covers Dashboard, Admin, Squad Picker and Team content; 5 new keys + 4 dead team-login keys removed ×3 (**355 total**), auth/match/profile verifiers retargeted (dashboard verifier now uses a rostered coach), E2E **30 tests** including single-login + public-match coverage |
| 27 | Age bands + tactical coverage | done — player profiles show a public age group and give coaches an inline `17–20 / 20s / 30s / 40s / 50s` editor; `0003_player_age_band.sql` is applied and constrains the field without storing dates of birth. The coach dashboard adds selectable **4-2-3-1 / 4-4-2 / 4-3-3 / 3-5-2** pitch heat maps from best + can-play positions, with injured players visible but excluded from available counts; `tactics.js` is pure/tested; 16 new keys ×3 (**371 total**), 4 new unit tests (**38 total**) |
| 28 | Public age view + tactical depth split | done — all active players have an age band; the player list and profile hero use consistent colour-coded category badges, and the public dashboard adds a five-band distribution with player counts, percentages and bars. Tactical pitch nodes now show separate `★ best-position` and `+ can-play` available counts instead of one opaque total; injured cover remains identified and linked in the detail panel. Shared `agebands.js` keeps order/labels/colours/distribution consistent; 3 new keys ×3 (**374 total**), **40 unit tests / 33 E2E** including an authenticated mocked coach-dashboard test |
| 29 | Match-page squad picker + attendance UX | done — the coach gets an add/remove **match squad** on `match.html?id=` for upcoming fixtures (status badges on the add cards, attending-first sort, declined/unavailable flagged, save → deactivate-then-insert into `saved_squads`), hidden for public visitors and played matches; `?v=<sha7>` cache-busting in `build:site` so stale JS can't show raw keys; E2E extended to 39 tests |
| 30 | Public pre-match forecast | done — `forecast.js` (pure, unit-tested) turns league-table attack/defence rates into expected goals λ, falls back to head-to-head averages, and runs a Poisson score grid into win/draw/loss probabilities + a most-likely scoreline; `match.html` shows it for upcoming fixtures with league comparison, H2H meetings, form pills, season stats and top-scorer watch — honest "no forecast yet" for first meetings without a table entry; 19 new keys ×3 |
| 31 | Full squad picker integrated + signup editor | done — the pitch/bench/roster picker from the retired standalone `squad-picker.html` now lives inside `match.html` (formation slots, 9-slot bench, search, core-weighted **Suggest squad**, copy lineup, save image, team sheet); coaches also edit this fixture's **signups** on the page (add a player as confirmed, move between statuses, remove) and the picker's roster badges follow the same state, with an **availability filter** (all / confirmed / waitlist / no response / declined / unavailable) stacking on the roster search; standalone page/CSS/JS removed, `verify-picker.cjs` repointed to the match page (+ live coach signups writes), 23 dead i18n keys pruned (**388 ×3**), E2E **40 tests** |
| 32 | Full public access + build badge | done — every login gate removed: migration `0004_public_access.sql` opens all site tables (view + write) to anon while `coach_roster` stays locked, the optional login remains only for write attribution (`entered_by`/`updated_by`/`saved_by`), and every page footer shows a build-info badge (commit + age); live suite reworked to public/anon probes; mobile layout pass on `match.html` (picker overflow + heading/bench/signup fixes, substitutes heading spacing) with 7 new layout tests — E2E **50 tests** |
| 33 | League table refresh + confirmed-default squad | done — `update-standings.cjs` (`npm run update:standings`, `-- --dry-run` previews) fetches the published Division 3 table **and league top scorers** from footyjapancompetitions.com into the now-generated `standings.js`, refusing anything the shipped contract can't represent (P = W+D+L, 3-1-0 points, points-then-GD order, exactly one us row; a point deduction stops the run for a human); the index gains a **League top scorers** list under the table (new key ×3, **389 total**), and the match squad's availability filter **defaults to Confirmed**; parser tested against a real HTML capture — +6 unit tests (**54**), +1 E2E (**51**) |
| 34 | Match page statistics | done — match.html gets much richer on both sides of kickoff: hero **matchday countdown + prev/next neighbour nav**; forecast gains **Home/Away record cells** and the **published D3 top scorers** (our players and this opponent's players accented); results gain a **Result in context** panel (form entering the match, its W/D/L run, season-to-date record, clean-sheet/biggest-win/heaviest-defeat chips) and a **Head-to-head series** panel (2+ meetings, this result highlighted); lineup rows carry each player's **season apps/goals through the match**; signups open with a **coverage strip** (confirmed · response % · GK/DF/MF/AT bands · injuries). New pure `forecast.context()`/`series()`/`venueSplit` engine — +3 unit tests (**57**), +4 E2E (**55**), +24 keys ×3 (**413 total**) |
| 35 | Published fixtures feed + opponent form | done — `update-fixtures.cjs` (`npm run update:fixtures`, `-- --dry-run` previews, `-- --no-sync` skips the DB step) scrapes every page of **footyjapancompetitions.com/fixtures-results**, keeps the `<h3>Division 3</h3>` sections (dates, kickoffs, venues, scores, scorer actions; refuses unparseable scores, markers that contradict a score, and layouts yielding no D3 rows) and regenerates the shipped `fixtures.js`; the same run **auto-inserts upcoming YC&AC fixtures the site has never seen** into `matches` (deduped by date + normalised opponent, ids continue the mNNN series) while reschedules, orientation/score mismatches and unentered results are **report-only warnings** — the script never edits a match row. `match.html` gains a **League form** panel showing both clubs side by side: form pills, W-D-L record, run, recent results with scorers, next fixtures — reviews read only **through the match date**, upcoming fixtures read today's feed (new pure `league.js`); parser tested against a real capture of six date-groupings across all divisions — +16 unit tests (**73**), +2 E2E (**57**), +5 keys ×3 (**418 total**) |
| 36 | League games + scoring distribution | done — the match forecast's league table gains a **games-played** row (P for both clubs straight from the standings row, sitting between position and record) and a new **Scoring distribution** group under it: over every published league game, each side's goals as a **0 / 1 / 2 / 3+ share bar** with a labelled count legend (one navy ramp light → dark, the is-us gold rail kept). New pure `league.js` `scoreSpread(feed, club, { through })` ignores the form window (a spread is a season view) but honours the same cut-off as `resultsFor`; the block renders whenever either club has feed games — a table-less opponent still shows our bars with their side as the honest empty state, and the whole group hides when neither has games — +1 unit test (**74**), +1 E2E (**58**), +3 keys ×3 (**421 total**) |

The plan (10 requirements mapped to screens) and the reasoning behind it live in [`PLAN.md`](PLAN.md).

## Data backend

1. Create a free account at [supabase.com](https://supabase.com) and a new project (any name/region).
2. In the dashboard open **SQL Editor** → paste the contents of each file in `supabase/migrations/`
   in filename order — `0001_init.sql` (fresh projects only), then `0002_injuries.sql`,
   `0003_player_age_band.sql`, `0004_public_access.sql`, `0005_confirmed_squads.sql`,
   `0006_player_membership.sql` and `0007_match_participation.sql` — → **Run**.
   (`0002` is idempotent — safe to re-run — and ends with a `select` that reports `injuries ready / 4`.)
   (`0003` is also idempotent and must be applied before age groups can be saved from a player page.)
   (`0004` is idempotent too — it opens every site table to public view + write and leaves only
   `coach_roster` locked.)
   (`0006` adds nullable YC&AC membership status without classifying any existing player;
   apply it before saving membership from a profile.)
   (`0007` adds student status and official-match status. It marks existing TML matches
   official and friendlies non-official; edit either classification in Admin → Matches.
   Student status starts as unknown and can be set on each player’s profile.)
   (Or install the Supabase CLI and run `supabase db push` from this folder.)
3. **Authentication → Users → Add user** (tick *Auto confirm*), optionally once:
   - your **coach account** — your own email. Since the access flip every page and write works
     without logging in; the login exists only so saved rows are attributed to a person
     (`entered_by` / `updated_by` / `saved_by`).
4. In **SQL Editor** register the coach (used for that attribution via `is_coach()`):
   `insert into coach_roster (email) values ('you@yourmail.com');`
   (`coach_roster` is the one table that stays private — it maps coach emails to auth users.)
5. **Project Settings → API Keys**: copy the keys into place.
   - **Project URL** (`https://<ref>.supabase.co`) → `config.js` → `supabaseUrl`
   - **Publishable key** (`sb_publishable_…`, the browser-safe replacement for the old *anon
     public* key) → `config.js` → `supabaseAnonKey`
   - the coach account email → `config.js` → `coachEmail` (and `teamEmail` if you keep a shared
     login; the login forms are password-only — the addresses are never typed)
   - **Secret key** (`sb_secret_…`, click the eye to reveal) is the old *service_role* equivalent:
     use it only as the `SUPABASE_SERVICE_ROLE_KEY` environment variable for the migration below —
     it bypasses RLS, so it must never go into `config.js` or any committed file.
     (The *Legacy anon, service_role* tab holds the old JWT-style keys; we don't need them.)
6. Import the existing sheet data — put both values in the local **`.env`** file (template is
   already in the folder, and `.gitignore` keeps it out of any future repository):
   ```powershell
   SUPABASE_URL=https://<ref>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=sb_secret_…
   ```
   Then simply run `node migrate-from-sheets.cjs` (env vars / `--url --key` flags also work).
   Check the report, then set both Google Sheets to **File → Share → Anyone with the link →
   Viewer** so they become a read-only archive.

Do not rename table or column names without updating `stats.js` and the pages that read them.

## Commands

| Command | Runs | Needs |
|---|---|---|
| `npm run setup:dev` | `npm ci` + Playwright Chromium + husky hooks — once per machine | network |
| `npm run verify` | **the gate**: syntax → unit → anon verifiers → Playwright E2E | network only |
| `npm run verify:fast` | syntax + unit only (what the pre-commit hook runs) | nothing, offline |
| `npm run verify:live` | `verify` + the 9 service-key suites | `.env` |
| `npm run test:e2e` | Playwright against the local server with a **mocked** Supabase | nothing |
| `npm run test:smoke` | Playwright against the **published** site (`SMOKE_COMMIT=` optional) | network |
| `npm run test:verify` / `test:verify:live` | the verifiers alone, `--group=anon` / `live` | `.env` for live |
| `npm run build:site` | whitelist copy of the publishable files → `_site/` + `build-info.json` | git |
| `npm run update:standings` | refresh D3 standings, scorers, results and yellow cards (`-- --dry-run` previews; `-- --no-sync` skips DB writes) | network |
| `npm run update:fixtures` | pull the published D3 fixtures + results into `fixtures.js` and add missing upcoming YC&AC fixtures to Supabase (`-- --dry-run` previews both, `-- --no-sync` skips the DB step) | network, `.env` for sync |
| `npm run update:band` | preview upcoming BAND fixtures and RSVPs; `-- --apply` adds missing fixtures and updates their signups | Google Chrome signed in to BAND, `.env` |
| `npm run serve` | local static server on port 4319 | nothing |

### Refresh match signups from BAND

```powershell
npm run update:band -- --sign-in            # one-time sign-in if needed
npm run update:band                         # preview the next three calendar months
npm run update:band -- --apply              # create missing fixtures and sync RSVPs
npm run update:band -- --match m011 --apply  # sync one existing upcoming fixture
```

Run locally with Chrome and `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` in `.env`. On Windows the command uses the dedicated BAND OpenCode browser profile by default; close that browser window before running it. Set `BAND_PROFILE_DIR` to use a different profile.

The sync scans the YC&AC Pulse BAND calendar for upcoming matches, including in-house games,
training matches and tournaments. It groups Standard and Priority signups for the same fixture
and preserves existing site fixtures and results. For TML RSVP sync, both signup lists are
required. A player on both lists is counted once: Going takes precedence over Waitlist, then No.
Subgroup-only events are listed without their private RSVP link or attendee list. To sync only
one existing TML fixture, `--match` uses the direct BAND event URLs saved in Admin when available.

If BAND uses a different display name, add a verified name-to-roster-ID mapping to the local, git-ignored `band-player-aliases.local.json` (for example, `{"BAND display name": "player_id"}`). Unmatched names are reported and skipped. The sync preserves manually entered statuses and only clears withdrawn BAND entries when every current RSVP can be matched. The changes appear in **Signups** and in the squad picker's availability filters on the match page.

## Verify

`npm run verify` is the single entry point. It runs four gates in order and stops at the first
failure:

| # | Gate | Command | What it checks |
|---|---|---|---|
| 1 | Syntax | `node scripts/check-syntax.js` | every git-tracked `.js`/`.cjs` parses (`node --check`), every `.json` is valid; skips `node_modules`, `_site`, `playwright-report`, `test-results`, `*.gs` |
| 2 | Unit | `node --test tests/unit/*.test.cjs` | 74 tests on the frontend logic with plain `node:test` (no framework): tier/reliability/coverage rules and the season split in `stats.js`, chart geometry + KPI maths + the wave-24 goal-timing/trajectory charts in `charts.js`, key parity, interpolation and the wave-21 key removals in `i18n.js`, the wave-25 standings table arithmetic + published order in `standings.js`, the wave-35 context/series/venue helpers in `forecast.js`, the footyjapancompetitions.com parser/renderer in `update-standings.cjs` (a real-HTML fixture), and the wave-36 fixtures-results parser + sync plan in `update-fixtures.cjs` (a real-HTML capture) with the form/fixture/spread helpers in `league.js` |
| 3 | Verifiers | `node scripts/run-verifiers.js --group=anon` | the live contract suites that need only the publishable key: `verify-i18n`, `verify-stats`, `verify-index`, `verify-render`, `verify-profile-render` |
| 4 | E2E | `playwright test` | 58 tests in `tests/e2e/` against `scripts/serve-static.js` with **every Supabase call mocked** (`page.route` → `tests/fixtures/public-data.js`): deterministic, no credentials, no network |

```powershell
npm run verify        # gates 1–4
npm run verify:live   # + the 9 suites that hold SUPABASE_SERVICE_ROLE_KEY in .env
```

The other nine verifiers (`verify-import`, `auth`, `coach`, `profiles`, `admin`, `match`, `team`,
`picker`, `injuries`) probe the public-access contract, create ephemeral users and write/restore
rows against the real project, so they only run where `.env` exists: `npm run verify:live`, before
you push.

> `verify-stats.cjs` carries an `EXPECTED` snapshot of the database (row counts, tier buckets).
> Entering a new match or editing the roster makes it fail **on purpose** — bump that block in the
> same commit and the suite goes green again.

### Enforcement points

- **Husky pre-commit** (`.husky/pre-commit`) runs `npm run verify:fast` — a file that doesn't parse
  or a unit regression cannot be committed.
- **GitHub Actions** (`.github/workflows/pages.yml`) runs the full `npm run verify` on every push
  and pull request, *then* builds the publishable artifact and deploys it. Pages is set to deploy
  from **GitHub Actions**, so a failing run means the site is **not** republished.
- **Post-deploy smoke** (same workflow, `npm run test:smoke`): polls `build-info.json` until the
  published commit matches the pushed SHA, then loads the public pages against live data —
  3 KPI tiles, no attendance surface, player cards, a real profile, no horizontal overflow, the
  build-info badge, and team pages rendering publicly (no more login bounce).

**Workflow rule:** change → pre-commit (`verify:fast`) → push → CI `verify` → CI builds + deploys
→ CI smoke-tests the published site. If any step is red, nothing ships.

## Publish with GitHub Pages

Deployment is a **workflow job**, not a branch: `main` → `.github/workflows/pages.yml` →
`verify` → `build:site` → `deploy-pages` → `smoke`.

One-time setup:

1. Create the GitHub repository and push this folder to `main` (`.gitignore` already excludes
   `.env`, `node_modules/`, `_site/` and the Playwright output).
2. **Settings → Pages → Build and deployment → Source: GitHub Actions** (that is what makes the
   workflow the gate — a red `verify` run leaves the currently published site untouched).
3. Nothing else: every push to `main` is verified, built and deployed automatically.

What gets published is the whitelist in `scripts/build-site.js` — pages, stylesheets, runtime
scripts, the crest, `favicon.svg` and tactical media, plus `build-info.json`, which the smoke test uses to confirm
the deployed commit. Verifier scripts, tests, `supabase/`, `PLAN.md`/`README.md` and — by
construction — `.env` are never copied into `_site/`.

The club crest is stored locally as `media/ycac-crest.png`, copied from YC&AC's public
[`cropped-ycac-logo4google.png`](https://ycac.jp/wp-content/uploads/2023/12/cropped-ycac-logo4google.png).
The former October 2025 crest URL returns 404; the local copy keeps the masthead, favicon and
social previews independent of that broken link.

Preview a build locally: `npm run build:site` then `npm run serve` (http://127.0.0.1:4319).

## Data source

The site reads **Supabase** (Postgres, through `data.js`) — nothing on the published site touches
Google Sheets any more. The two original workbooks are a read-only archive: keep both Sheets set to
**Anyone with the link: Viewer**. `migrate-from-sheets.cjs` (the one-time Phase 1 import) is the
only script that still knows their gviz URL.

Each player's profile has an **Injury status** panel to record an injury, edit its details and
expected return, or mark the player recovered. Injury details are public and publicly editable
under the existing access policy. Recovery removes the current record; no injury history is
kept. The editor detects a concurrent change and asks the user to reload rather than overwrite it.
The Admin injuries list links to the same editor.

Each profile also has a **YC&AC membership** selector: unknown, member or non-member.
Existing players start as unknown. Membership status is public and publicly editable under
the existing players access policy.

League-wide data comes from the competition: cross-fixtures aren't in our database, so
**`npm run update:standings`** pulls the published Division 3 standings + top scorers from
**footyjapancompetitions.com/standings** into the shipped `standings.js` (generated, never hand-edited
— the script validates the unit-test contract before writing and prints the round's diff). Run it
after each round completes and commit the result.

The fixtures/results feed comes from the same site: **`npm run update:fixtures`** pulls every
published Division 3 match (fixtures with kickoff/venue, results with scores and scorer actions) from
**footyjapancompetitions.com/fixtures-results** into the shipped `fixtures.js` (generated, likewise
never hand-edited) — the match page's League form panel reads both clubs from it. Results also
carry `yellowCards.home` / `yellowCards.away`, preserving every booking with its match date and
opponent. The same run
compares the feed's upcoming YC&AC fixtures with `matches` and **inserts any fixture the site doesn't
have yet** (deduped by date + opponent; ids continue the mNNN series — bump `verify-stats.cjs` in the
same commit when rows land). Missing scores on uniquely matched league games are filled in;
goal rows are imported only when the full published scorer list maps to roster players and
the match has no existing goals. If a published scorer has no unique exact roster match, the
updater asks for the player's roster ID and explicit confirmation **before any database changes**.
Existing scores, assists and minutes are never overwritten. Reschedules, score conflicts and
incomplete scorer lists are reported for manual review. Historical matches absent from the
database are still report-only.

**Either update command now refreshes both feeds**, including top scorers and yellow cards.
Both accept `-- --dry-run` (no file/database writes or prompts) and `-- --no-sync` (generate the
published files without touching Supabase). If there is no interactive terminal, an unresolved
scorer stops the sync without database changes: ask the user, then pass their confirmed identity,
for example `npm run update:fixtures -- --confirm-scorer "m008:Ryoga Ishikawa=ryoga"`. The
confirmation applies only to that scorer in that match; repeat the option for other names.
Existing goal rows are never changed to match a confirmation. Commit the generated files to publish;
review the console's warnings and update the live verifier row counts if database records were added.

`match.html` shows bookings for the match and each player's known season total, dates/opponents,
one-card-away warnings and suspension history. Team-reported yellow cards live in the separate
`team-bookings.js`, keyed by match ID and player ID; they do not change the locked squad, appearance
records, or generated `fixtures.js`. Add an entry with its own stable ID only when the team has
reported a booking; do not invent a minute or official name. An updated league feed replaces at most
one report when its player name uniquely matches a roster display/full name and its date/opponent
uniquely match the local fixture. Unknown names and ambiguous matches are not guessed, so a report
and an unmatched published entry may refer to the same booking and need manual review.

Every third league yellow earns a one-game league suspension; friendlies do not serve bans. Seasons
reset in August, past reviews stop at the match date, and future bans are projected onto the next
scheduled league fixture. Squad restrictions apply only when three **published** bookings independently
support a ban for an unambiguously matched player. Calculations that depend on a team report are
clearly provisional and never block selection by themselves. A completed game alone does not confirm
that a provisional ban was actually served. All totals and projections can be incomplete if bookings
are missing or names do not match, and must be confirmed with the league. The goals panel falls back
to published scorer names when no local goal rows exist.

Upcoming `match.html` pages also include **BAND sign-up drafts**: separate editable, copy-ready
STANDARD and YC&AC Priority + Starting GK descriptions using the supplied Japanese/English
templates, with separate editable/copyable bilingual event titles. Match date, opponent, venue and competition come from the fixture; meeting and warm-up
default to 60 and 40 minutes before kickoff, with 11-a-side / 40-minute halves. Unknown details
remain TBC. STANDARD closes 2 days before match day at 21:00 JST; Priority closes 15 days before
at 21:00 JST. Both descriptions include exact deadline dates. Each draft also shows manual BAND
settings instructions for its deadline, an alert at 21:00 JST one day before that deadline, and a
match alert at 21:00 JST the day before the match. No notifications are scheduled automatically.
STANDARD alone includes the participation
fee. Draft edits survive language changes but are not saved across reloads, written to
Supabase, or posted to BAND. If clipboard access is denied, the text is selected for manual copying.
