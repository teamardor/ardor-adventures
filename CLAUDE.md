# Ardor Adventures website rebuild: project brief

Owner: runs Ardor Adventures (running events, Newport, Oregon). Technical, hand-codes the site in Notepad++ today. This folder is a LOCAL TEST COPY on a test workstation. Never deploy or touch the live HostGator site unless asked.

## Decisions made
- Fresh reset, but keep stable URLs: `/events/<slug>/`, `/results/`; add `/live/` (race-day hub).
- Git repository + small Node build script. No framework. Plain HTML/CSS/JS, Bootstrap 5.3.3.
- Two kinds of data:
  - Deploy-time (events, years, sponsors, Team Ardor, FAQs): files in Git, edited via a Git-backed admin (e.g. Decap CMS), build, deploy.
  - Live (registration counts, live results, volunteer slots, race-day alerts): small AWS API (Lambda/API Gateway/DynamoDB, cached 1 to 5 min) at e.g. api.ardoradventures.com. Secrets only server-side.
- Static site stays on HostGator for now (deploy by SFTP from GitHub Actions); API lives on AWS.
- Build order: (1) global foundation + event template together, (2) community pages (Team Ardor, Rogue Seals), (3) pilot event Turkey Trot, then Resolution Run (Jan 2, 2027), then Shamrock Run and Run Love Run.

## Stack and integrations
- Registration: RunSignup (has API; register as API caller: `rsu_api_reg` token + `X-RSU-API-REG-SECRET` header; participants endpoint supports `after_registration_id` / `modified_after_timestamp`; max 2 concurrent calls) and UltraSignup (no API: manual export upload or hand-entered counts).
- Timing/results: RACE|RESULT 14 (event IDs per event; Turkey Trot 2026 = 420621; Finisher Card link: `https://my.raceresult.com/<eventId>/details0/certificate/<ID>/Finisher%20Card`). Archive finished years as JSON; live RR embed while provisional.
- Photos: SmugMug (old) and AWS S3 + Rekognition (bib text + face search) on `/events/run-love-run/photos/` and `/events/shamrock-run/photos/`. Needs shared component, privacy notice, bib-only for Kids Run.
- Maps: Mapbox on `/events/shamrock-run/course-maps/` (3D flyover, elevation profile). Extend to all events; add LED-wall mode on `/live/`.
- Messaging: Twilio SMS; Amazon SES SMTP for email; EmailOctopus kept until a newsletter module exists. RR14 should use SES SMTP (RR's own server sends max 10 emails).

## Known issues to fix in the existing site
- Navbar links (`/race-info/...`) and footer links (`/schedule/`, `/faq/`, `/volunteer/`) disagree; standardize one page set.
- `includes.js` fetches navbar/footer in the browser (flash, SEO): inline at build time.
- `ardor.css`: `@import` of Google Fonts blocks render; `.event-card` defined twice; global `section.container` padding; active-link check needs prefix match.
- `results/view.html` injected the URL `name` param with `innerHTML` (XSS): use textContent. (A fixed version exists in the earlier results refresh.)
- Event config files in use vs. not in use: `event-config.json` is NOT in use; start list page IS live.
- Unconfirmed: volunteer link `ardor.run/turkey-vol`; Turkey Trot start times; 2027 Thanksgiving (Nov 25, 2027).

## Brand
Navy `#003366`, dark `#001a33`, gold `#F8B400`; Oswald headings. Turkey Trot theme: `--tt-primary #F4B544`.

## First tasks for this session
1. Inspect the folder structure; list duplicated includes, inconsistent paths, shared vs per-event CSS.
2. `git init`, add `.gitignore` (exclude large media, secrets), commit baseline.
3. Propose repo layout (`src/`, `data/`, `build/`, `dist/`) and the `event.json` schema; wait for approval before moving files.
4. Build script: inline navbar/footer, generate menus from `event.json`, generate results manifest.
