# Ardor Adventures website

Data-driven static site. Plain HTML/CSS/JS + Bootstrap 5.3.3, built by a small Node script with **no npm dependencies** (Node 20+).

```
npm run build      # build into dist/
npm run check      # build + fail on broken internal links (run before deploying)
npm run serve      # preview at http://127.0.0.1:8080/
```

Use `127.0.0.1`, not `localhost`: RACE|RESULT's embed script treats `localhost` as its own dev server.

## Where things live

| Folder | What | Edit it when… |
|---|---|---|
| `data/events/<slug>.json` | One file per event: dates, races, schedule, FAQ, sponsors, RR IDs | Almost always. This is the main thing you edit. |
| `data/site.json` | Menus, footer, social links, redirects, API switch | Changing navigation or adding a redirect |
| `data/sponsors.json` | Sponsor names + logos (shared by all events) | New sponsor |
| `data/staff.json`, `data/community.json` | About page team, Team Ardor runs, volunteer roles, partners | Those pages change |
| `src/events/_types/*.html` | One template per event page type (shared by every event) | Changing how *every* event page looks |
| `src/events/<slug>/<page>.html` | Optional per-event override of one page | One event needs something unique |
| `src/pages/**` | Site pages (home, results, live, about…) | Editing those pages |
| `src/partials/`, `src/layouts/` | Navbar, footer, head, event header… | Site-wide layout |
| `src/css/ardor.css`, `src/js/` | Styles and scripts | |
| `static/` | Images, GPX, vendor files; copied as-is to the same URL | Adding images |
| `legacy/` | The old site, untouched, for reference. Not deployed. | Never; delete once migrated |
| `dist/` | Build output = what gets uploaded. Git-ignored. | Never by hand |

## How events stay up to date by themselves

Each event's **status** is worked out from its dates every time the site builds:

`upcoming` → `registration` → `race-week` (7 days out) → `race-day` → `post-race`

The status changes the hero buttons (Register → Live → Results/Photos), banners, the start-list page, the home page lists and the `/live/` hub. Set `"statusOverride": "cancelled"` (or `postponed` or `sold-out`) to force a status.

**Pages appear when their data exists.** Add `schedule` to a year and the Schedule page and menu link appear. Add `faq` and the FAQ appears, and so on. To start a new year, add `"2027": { … }` under `years`; the newest year becomes the current one.

**Results stay on this site.** Every year with a `timing.raceresultEventId` gets its own page at `/events/<slug>/results/<year>/` with the RACE|RESULT results embedded, plus year tabs. `/results/` lists the newest results first and has a search box (e.g. "shamrock 2024"). Results count as final unless that year has `"results": { "final": false }`, which shows a "Provisional" badge. A year whose race date is still ahead is left out automatically.

Text fields accept light formatting: `**bold**`, `*italic*`, `[link text](https://…)`, blank line = new paragraph, lines starting `- ` = list.

Test what a page will look like on another day:

```
BUILD_DATE=2026-11-26 OUT_DIR=.cache/test node build/build.js
```

## Rules the build enforces

- No secrets in `data/`: keys named like `token`/`secret`/`password`, or RACE|RESULT URLs containing API keys, stop the build. Secrets belong in the AWS API.
- Event file name must match its `slug`; sponsors must exist in `sponsors.json`; dates are `YYYY-MM-DD`; start times `HH:MM` (24h).
- `npm run check` fails on any internal link that doesn't resolve to a page or a redirect.

## Results archive and runner search

Finished results are saved from RACE|RESULT into `data/results/<slug>/<year>.json` (committed, public result fields only). Each archived year gets a winners summary on its results page and is included in **Find a runner** on `/results/`.

```
npm run archive                         # archive every year that has a key (skips years already saved as final)
npm run archive -- turkey-trot 2026     # (re)archive one year, e.g. once provisional results are final
```

Keys go in `.secrets/raceresult.json` (git-ignored), never in `data/`:

```json
{ "keys": { "420621": "SIMPLE_API_KEY" } }
```

In RR14, for each event: make one results list with **public fields only** (place, bib, name, race, time, pace, age group, gender, city, laps/miles), then Settings → API → Simple API → add a key for that list. Any other field (phone, email, shirt size…) is dropped by the archive script anyway, but don't include them.

Kids races are left out of the runner name search and get no podium in the winners summary.
