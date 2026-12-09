# Ardor Adventures website and race operations

Owner: race director of Ardor Adventures (running events in Newport and the central Oregon coast). Technical; hand-coded the old site in Notepad++. Claude is the lead partner for the website **and** the business around it: marketing, registration, sponsors, volunteers, race-day operations.

**This repo is public on GitHub.** Nothing private goes in it: no keys, passwords, personal emails or phone numbers, sponsor money talk, unconfirmed partners or budgets. Those go in the git-ignored folders listed under *Private material*.

## How we work
- **Take the lead.** Recommend one option with the reason; push back when there's a better way. Don't list options without a pick.
- **Tone:** small, personal, local. Written as "I/we", short beats polished. Oregon Coast, Newport and marine-life touches (Hatfield Marine Science Center, tides, otters, octopus) are welcome in error, empty and loading states and in themes, never in place of plain race info.
- **Promise only what we always deliver.** Extras stay surprises.
- **Commit or push only when asked.** A push to `main` updates staging only. **The owner publishes production.**
- **Ask before** any AWS, DNS, RunSignup, RACE|RESULT or Google change, and before anything is sent (emails, texts, posts). Save a rollback before AWS/DNS changes.
- Claude never types passwords or sign-in codes: the owner signs in, then Claude continues.
- Photos showing a minor's face are handled by hand; the Kids Run gets bib-only photo search.
- One chat per piece of work (an event build, a campaign, a fix). Record what a later chat needs in this file, the event file, `docs/`, or memory, not only in the conversation.

## The site
Static site: plain HTML/CSS/JS + Bootstrap 5.3.3, built by `build/build.js` (Node 20+, no runtime dependencies). Details in `README.md`.

```
npm run dev       # build + serve at http://127.0.0.1:8080/ (use 127.0.0.1, not localhost)
npm run check     # build + fail on broken links; run before every commit
npm run archive   # save RACE|RESULT results as JSON (see README)
npm run social -- <plan>   # social kit images from social/<plan>.json
npm run survey -- <slug> <year>   # post-race survey summary (private, docs/marketing/surveys/)
```

| Where | What |
|---|---|
| `data/events/<slug>.json` | One file per event: years, races, prices, schedule, FAQ, checklist, callouts, cause, theme. Pages appear when their data exists. |
| `data/site.json` | Menus, footer, redirects, analytics ID, API URLs, site notices |
| `data/themes.json` + `build/lib/themes.js` | Event theme presets (colours + SVG motif) |
| `data/sponsors.json`, `staff.json`, `community.json`, `faq.json` | Shared data |
| `src/events/_types/*.html` | One template per event page type, shared by every event |
| `src/events/<slug>/<page>.html` | Optional one-off override for a single event |
| `src/pages/`, `src/partials/`, `src/layouts/` | Site pages and shared layout |
| `src/css/ardor.css`, `src/js/` | Styles and scripts (`site.js` holds analytics click tracking) |
| `static/` | Images, GPX, vendor files, copied as-is |
| `aws/` | API code: contact form, survey, photo search, start lists |
| `raceday/hub/` | Race-day hub (check-in, kiosk, big screen); see its README |
| `docs/` | Playbooks and plans (see below) |

URLs: `/events/<slug>/` plus flat subpages (`schedule/`, `faq/`, `course-maps/`, `results/<year>/`, `our-cause/`, `youre-in/`…), `/results/`, `/live/`. Old URLs are 301-redirected via `data/site.json`.

Brand: navy `#003366`, dark `#001a33`, gold `#F8B400`, Oswald headings. Each event has its own theme preset; the shared templates keep every event recognisably Ardor.

## Hosting and deploys
- **Production:** www.ardoradventures.com on AWS (S3 + CloudFront, Route 53) since 2026-12-03. HostGator is retired as a fallback; `docs/publishing.md` and the `Retired:` workflows describe the old HostGator route.
- **Staging:** https://staging.ardoradventures.com (basic auth; credentials in `.secrets/staging-site.txt`). Every push to `main` deploys it via `.github/workflows/deploy-aws.yml`.
- **Publish production:** GitHub → Actions → *Publish to AWS* → target `production`, type `publish`. The owner does this.
- **API:** AWS Lambda/API Gateway (contact form, photo search, start lists). Secrets live only server-side or in GitHub Actions secrets.

## Integrations
- **RunSignup:** registration for most events (race pages, add-ons, donations, charity partners). API keys in `.secrets/`.
- **UltraSignup:** some trail events; no API.
- **RACE|RESULT 14:** timing. Event ID per year in `years.<year>.timing.raceresultEventId`; finished years archived to `data/results/`.
- **Google Analytics 4** (`G-6P0QWN603F`): loads on the live domain only. `window.aaTrack()` records register, donate, volunteer, sponsor, partner and contact clicks. `?ga-debug` logs to the console; `?staff=1` marks a browser as internal. Search Console is linked. A Monday report emails the owner.
- **Photos:** AWS S3 + Rekognition search (bib and face) on event photo pages; older years on SmugMug.
- **Maps:** Mapbox course maps (`src/js/course-map.js`, `data/courses/`).
- **Email:** EmailOctopus for newsletters, Amazon SES for site mail. **SMS:** Twilio rebuild on hold.

## Event status (December 2026)
| Event | Next date | Site |
|---|---|---|
| Turkey Trot | Nov 2027 | Done (pilot event) |
| Resolution Run & Otter Plunge | 2027-01-02 | Done; partner Elakha Alliance (Our Cause page) |
| Perpetua Fat Ass | 2027-01-09 | Done; Yachats theme planned |
| Super El Niño Endurance Run | 2027-01-30 | Done; registration open (RunSignup). Loop is provisional until wheel-measured; plan in `docs/super-el-nino-2027.md` |
| **Run Love Run** | 2027-02-13 | **Next**: about 90%; final review |
| Seafood & Wine 5K | 2027-02-28 | comingSoon |
| Shamrock Run | 2027-03-13 | Done (course map polish later, all events) |
| Loyalty Days, Lincoln City Half, Chakra Blast | May 2027 | comingSoon |
| Celebration Run, Tufted Puffin, Twisted Pine, Pride Run, Día de los Muertos | Jul–Oct 2027 | comingSoon |

Work through events by race date. Remove `comingSoon` when an event's pages are finished. Timing-only clients (races Ardor times for other organisers) stay off this site.

## Starting or finishing an event
1. Read `docs/race-playbook.md` (the countdown for every race) and use Resolution Run (`data/events/resolution-run.json`) as the most complete example.
2. In the event file, fill in: the new year (date, races with `start` times, prices, `registration.url`/`opens`/`closes`/`priceIncrease`, `keyDates`), `intro`, `highlights`, `schedule`, `faq`, `checklist`, `gettingThere`, `callouts`, course data, sponsors, volunteer link, and a `youreIn` block for the post-registration page.
3. Give it its own life: a theme preset (or a new one in `data/themes.json`), its own photos, a local story. Reuse the shared templates rather than one-off pages.
4. Match RunSignup to the event file (prices, dates, add-ons); back up its race description to `docs/runsignup/`.
5. `npm run check`, look at it on `127.0.0.1:8080` (phone size too), commit when the owner asks, check staging.
6. Remove `comingSoon`; the owner publishes.
7. Marketing: email plan in `docs/email/<event>-<year>.md`, social kit in `social/<event>-<year>.json`, UTM-tagged links, a GA check after launch.

## Docs worth knowing
- `docs/race-playbook.md`: countdown checklist per race (website, registration, email, race day, after).
- `docs/automation-roadmap.md`: 2027 automation plan (photos, video, approval inbox).
- `docs/aws-hosting-plan.md`: how hosting works, with rollback.
- `docs/surveys.md`: post-race survey for every event (questions, sending, `npm run survey` reports into git-ignored `docs/marketing/surveys/`).
- `docs/course-maps.md`, `docs/team-ardor-calendar.md`, `docs/venue/`, `docs/medals/`, `docs/email/`.

## Private material (git-ignored, on the owner's workstation only)
- `.secrets/`: API keys, staging password, rollback files.
- `docs/marketing/`: campaign plans, sponsor talks, budgets, partner terms not yet public.
- `legacy/`: the old site, for reference only. Contains old keys: never commit or push it.
- `raceday/hub/config.json`, `raceday/hub/var/`: race-day keys and runner data.
