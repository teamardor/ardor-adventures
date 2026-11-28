# Rebuild proposal: repo layout and `event.json`

Status: **approved 2026-11-27 and implemented.** See section 5 for the decisions made and [README.md](../README.md) for how to use the build. Baseline commit `18e1fe0`. Sections 1–4 are kept as written at approval time.

## 1. What the current folder looks like (inspection, 2026-11-27)

About 1,240 files and 183 MB (Composer vendor included). After ignores, 1,133 files are tracked.

### Navbar/footer includes: 46 copies, 2 loading methods
- **Global:** `assets/includes/navbar.html` + `footer.html`, loaded in the browser by `assets/js/includes.js`. There are also `navbar.php` / `footer.php` versions, used by the `.php` pages.
- **Per event:** most events have their own `events/<slug>/assets/includes/navbar.html` + `footer.html`, fetched by inline scripts. 26 pages fetch includes at runtime.
- **Variants:** `navbar-post.html`, `footer-post.html` (Turkey Trot), `navbar-pre.html`, `footer-pre.html` (Perpetua old), `breadcrumb.php`, `hero.php`, `hero-thankyou.php` (Twisted Pine).
- **Legacy root-level navbars:** `celebration-run/navbar.html`, `newport-pride-run/navbar.html`, `twisted-pine-run/navbar.html`.
- Only the Turkey Trot navbar is identical between `turkey-trot/` and `turkey-trot-old/`. Every other include has drifted.

### Inconsistent paths: link targets that do not exist
| Link | In | Actual page |
|---|---|---|
| `/about-us/` | global navbar | `/about/` |
| `/faq/`, `/volunteer/` | global footer | none (`/get-involved/volunteer/` exists) |
| `/events/turkey-trot/faq/`, `/schedule/`, `/volunteer/` | TT footer | `/events/turkey-trot/race-info/...` |

Other naming drift:
- Event subpages are named `race-details/`, `race-info/` and `race-day-guide/` on different events.
- Start lists live at `start-list/` and `startlist/`.
- Images live in `assets/images/` and `assets/img/`.
- Font Awesome is in three copies: 6.5.2, 6.7.2 and `assets/webfonts`.

### Duplicate and legacy trees (about 72 MB)
- Old copies of events:
  - `events/*-old` (turkey-trot, shamrock-run, run-love-run, perpetua-fatass, lincoln-city-half)
  - `events/resolution-run-new`
  - `events/pride-run-1`
- Pre-`/events/` sites: `celebration-run/`, `newport-pride-run/`, `twisted-pine-run/`, `races/`.
- 84 image/PDF files are exact byte duplicates. Examples: the Loyalty Days flyer (8 MB, 2 copies) and the Oregon Coast Bank logo (4.3 MB PNG, 3 copies).
- Leftover root files: `index-good.html`, `index-old.php`, `results/view-old.html`, `comingup.html`, `rr.html`, `info.php` (phpinfo; remove from the server).

### CSS: shared vs per event
- **Shared:** `assets/css/ardor.css` is current. `aa.css`, `aa-1.css`, `aa-main.css`, `aa-main-old.css` and `aa-old.css` are legacy, plus `results.css`.
  - Bootstrap is stored twice (`bootstrap.min.css` and an identical `bootstrap.min-old.css`).
  - `twisted-pine-run/` has its own Bootstrap.
- **Per event:**
  - one theme file each: `tt.css`, `nsr.css`, `rlr.css`, `nrr.css`, `pfa.css`, `lch.css`, `ddlm.css`, `tp.css`, `tpr.css`, `rp.css`, `pride.css`, `ncr.css`, `summer-solstice.css`
  - dated forks: `nrr-122824.css`, `nrr-123125.css`
- Confirmed in `ardor.css`: Google Fonts `@import` on line 1, and `.event-card` defined twice (lines 447 and 804).
- `results/view.html` is already the fixed version (no `innerHTML`). The vulnerable copy still exists as `results/view-old.html` and should not be deployed.

### Secrets and personal data (kept out of Git)
- **Hardcoded credentials:**
  - `assets/includes/smtp_config.php` holds the AWS SES SMTP user and password.
  - `contact/contact.php` held a second SES SMTP user/password and the reCAPTCHA secret. These now live in the git-ignored `contact/contact_secrets.php`.
- **Other secrets:** `.env` (SendGrid, reCAPTCHA), `sms/config.php` (dashboard password). Twilio credentials are already outside the web root.
- **Personal data:** `sms/messages.json` (phone numbers), `*_interest.json` (names and emails), `pfa_logs_2026.json`, `error_log` files.
- **Client-side keys:**
  - The Google Maps key is in about 15 route-map pages. Restrict it to your domain referrers in Google Cloud.
  - Read-only RACE|RESULT list keys are in page JS and `event-config.json`. They are visible to anyone today; move them behind the AWS API.
- **Recommendation:** rotate both SES SMTP credentials. They have sat in plain files on a test workstation and a shared server.

## 2. Proposed layout

```
/
├─ src/                      # hand-written source (what you edit)
│  ├─ partials/              # ONE navbar, ONE footer, head, event-subnav, results widget
│  ├─ layouts/               # base.html, event.html, event-subpage.html, live.html
│  ├─ pages/                 # site pages: index, about, contact, results, live, community/*
│  ├─ events/<slug>/         # page bodies only when an event needs custom content
│  ├─ css/                   # ardor.css (global) + themes/<slug>.css (variables only, ideally)
│  └─ js/                    # shared modules: nav.js, results.js, live.js, photos.js, maps.js
├─ data/                     # deploy-time content (edited via Decap CMS)
│  ├─ site.json              # nav order, social links, footer links
│  ├─ events/<slug>.json     # one file per event (schema below)
│  ├─ sponsors.json, team-ardor.json, faqs/<slug>.json
│  └─ results/<slug>/<year>.json   # archived final results
├─ static/                   # copied as-is: images, fonts, PDFs, GPX/GeoJSON, vendor libs
│  └─ events/<slug>/...      # keeps today's /events/<slug>/assets/... URLs working
├─ php/                      # server-side PHP kept as-is for now (contact, sms, PFA)
├─ build/                    # Node build scripts (build.js, lib/*), no framework
├─ schemas/event.schema.json # validated at build; also feeds Decap CMS config
├─ admin/                    # Decap CMS config (later)
├─ legacy/                   # old trees parked here until redirects exist, then deleted
└─ dist/                     # build output = exactly what SFTP uploads (git-ignored)
```

Build steps (`node build/build.js`):
1. Load and validate `data/` against `schemas/`.
2. Render pages: `layout` + `partial` + `data`, with includes inlined (no runtime `fetch`).
3. Build each event's subnav from its `event.json` `pages` list.
4. Write `dist/results/manifest.json` from `data/results/**` and RR IDs.
5. Copy `static/` and `php/`, and write `.htaccess` redirects for every retired URL.

Kept URLs: `/events/<slug>/` and its subpages, `/results/`, plus the new `/live/`.

## 3. `event.json` (one file per event, `data/events/<slug>.json`)

```jsonc
{
  "slug": "turkey-trot",                 // = URL /events/turkey-trot/
  "name": "Newport Turkey Trot",
  "shortName": "Turkey Trot",
  "status": "upcoming",                  // upcoming | registration | race-week | live | provisional | final | archived
  "theme": { "primary": "#F4B544", "css": "themes/turkey-trot.css" },
  "location": { "name": "...", "city": "Newport, OR", "lat": 44.63, "lng": -124.05 },
  "beneficiary": { "name": "Lincoln County Food Share", "url": "..." },

  "pages": [                             // drives the event subnav + which pages get built
    { "id": "overview",    "label": "Overview",     "path": "" },
    { "id": "race-info",   "label": "Race Info",    "path": "race-info/" },
    { "id": "course-maps", "label": "Course Maps",  "path": "race-info/course-maps/" },
    { "id": "schedule",    "label": "Schedule",     "path": "race-info/schedule/" },
    { "id": "faq",         "label": "FAQ",          "path": "race-info/faq/" },
    { "id": "volunteer",   "label": "Volunteer",    "path": "race-info/volunteer/" },
    { "id": "start-list",  "label": "Start List",   "path": "start-list/" },
    { "id": "results",     "label": "Results",      "path": "results/" },
    { "id": "photos",      "label": "Photos",       "path": "photos/" },
    { "id": "sponsors",    "label": "Sponsors",     "path": "sponsors/" }
  ],

  "currentYear": 2026,
  "years": {
    "2026": {
      "date": "2026-11-26",
      "registration": {
        "provider": "runsignup",          // runsignup | ultrasignup | none
        "raceId": 78304,
        "url": "https://ardor.run/turkey-reg",
        "opens": "2026-08-01", "closes": "2026-11-25T20:00:00-08:00"
      },
      "races": [
        { "id": "10k",  "name": "10K",      "distanceKm": 10, "start": "09:00",
          "course": { "geojson": "/events/turkey-trot/assets/maps/10k-2026.geojson", "gpx": "...", "image": "..." } },
        { "id": "5k",   "name": "5K",       "distanceKm": 5,  "start": "09:00", "course": { } },
        { "id": "kids", "name": "Kids Run", "start": "08:30", "kids": true, "photoSearch": "bib-only", "course": { } }
      ],
      "timing": {
        "raceresultEventId": 420621,      // public ID only, no keys here
        "finisherCardTemplate": "Finisher%20Card"
      },
      "results": { "archive": "/data/results/turkey-trot/2026.json" },   // set when final
      "photos": { "provider": "s3-rekognition", "galleryId": "tt-2026", "smugmugUrl": null },
      "volunteer": { "url": "ardor.run/turkey-vol", "confirmed": false },
      "hero": "/events/turkey-trot/assets/images/hero/2026.webp",
      "sponsors": ["arctic-circle", "oregon-coast-bank", "port-of-newport", "city-of-newport"],  // ids into sponsors.json
      "schedule": [ { "time": "07:30", "item": "Packet pickup opens" } ],
      "notes": "Start times unconfirmed"
    },
    "2025": { "date": "2025-11-27", "...": "..." }
  },

  "seo": { "title": "...", "description": "...", "ogImage": "..." }
}
```

Design rules:
- **No secrets in event data.** RACE|RESULT API keys, RunSignup tokens and similar live only in the AWS API config. `event.json` holds public IDs only.
- **Content vs live data.** Values that change during the season (counts, live results, slots, alerts) come from `api.ardoradventures.com`. `status` and the dates are content; the live API can override `status` on race day.
- **Sponsors** are referenced by ID, so one logo file serves every event. This removes the duplicated 4.3 MB PNGs.
- **`pages`** is the single source for the subnav. The build fails on a link that would 404.

## 4. Decisions needed before moving files
1. Approve or change the layout above.
2. **Subpage naming.** Proposed: keep Turkey Trot's `race-info/...` scheme as the standard, and 301-redirect `race-details/` and `race-day-guide/` to it.
3. **Footer links.** Proposed: add a real global `/faq/` page and make `/volunteer/` a redirect to `/get-involved/volunteer/`. The alternative is to drop both links.
4. **Legacy trees** (`*-old`, `-new`, `-1`, root `celebration-run/`, `newport-pride-run/`, `twisted-pine-run/`, `races/`). Proposed: park them in `legacy/`, excluded from `dist/`, with redirects for any URL that still gets traffic.
5. **Resolution Run.** Which folder is current: `resolution-run/` or `resolution-run-new/`?

## 5. Decisions made (2026-11-27)

1. **Layout approved** and in place. The old site is parked unchanged in `legacy/` (not deployed). It is reference material: delete it once everything is migrated.
2. **Subpage naming: flat URLs**, not Turkey Trot's `race-info/` scheme: `/events/<slug>/schedule/`, `course-maps/`, `faq/`, `volunteer/`, `our-cause/`, `start-list/`, `results/`, `photos/`, `sponsors/`.
   - Flat URLs are shorter, match most existing events, and match the URLs the old Turkey Trot footer already linked to.
   - Every old `race-info/…`, `race-details/`, `race-day-guide/…`, `startlist/`, `beneficiary/` URL gets a 301 redirect, generated into `.htaccess` for every event.
3. **Footer links:** `/faq/` is now a real page indexing each event's FAQ. `/volunteer/` and `/about-us/` redirect.
4. **PHP retires.** The site is pure static HTML/JS. The PHP features move to the AWS API one at a time; until each is ready, its legacy PHP can stay on HostGator.
   - Contact form (SES)
   - SMS inbox (Twilio)
   - Perpetua Fatass interest list and start list
   - Newsletter signup
   - The new contact form only appears once `site.json` `api.enabled` is `true`.
5. **`event.json` changes from section 3:**
   - `pages` is optional. Pages are built automatically when their data exists, and `hidePages` / `pageLabels` override that.
   - `status` is computed from dates; `statusOverride` is for cancelled, postponed or sold out.
   - `currentYear` defaults to the newest year.
   - FAQ, volunteer, cause, highlights and callouts live at event level; dates, races, schedule, timing, photos and sponsors live per year.
6. **Resolution Run:** `resolution-run/` is the current one (confirmed). Migrated, with GPX/GeoJSON routes generated from the old coordinate files. Its 2027 details still need confirming (see `needsReview` in its data file).
7. **McKenzie River Trail Run** is not an Ardor event (Ardor only times it), so it's removed from this site. A separate timing-company website is planned; McKenzie's results, and later the results for Ardor's own events, will move there.
