# Publishing to ardoradventures.com

Publishing is manual: GitHub → **Actions** → **Publish to production** → **Run workflow** → choose a mode → type `publish`.
Every push still updates staging automatically; the live site changes only when you run this.

## Modes
| Mode | Use it for | What it does |
|---|---|---|
| **update** | everyday publishing | Uploads new and changed files; deletes nothing. First saves every live file it replaces to `~/site-backups/before-publish-<date>.tar.gz`. |
| **reset** | the first publish (clean slate) | Uploads the new site to `~/new-site-<date>/` while the old one keeps running, then moves the old site's files into `~/old-site-<date>/` and moves the new site in (a few seconds). |
| **rollback** | undoing a reset | Give the reset's `<date>` (shown in the run's notice). Moves the new site out to `~/rolled-back-<now>/` and the archived old site back in. |

Nothing is ever deleted: the old site sits in `~/old-site-<date>/` (outside the website, not reachable from the web) until you remove it yourself.

## What a reset moves
Only the old site's own files and folders (listed in `deploy/old-site-entries.txt`) and anything the new site replaces. `.well-known`, `cgi-bin` and anything unrecognized (for example another domain's folder) stay where they are; the run lists any unrecognized entries so you can decide.

Old addresses keep working through redirects (`redirects` and `redirectPrefixes` in `data/site.json`): old event folders, `-old` copies, `/celebration-run/`, `/newport-pride-run/`, `/twisted-pine-run/`, `/races/`, `/results/live/`, `/certificates/` and loose old pages inside event folders all forward to the matching new page.

## Safety checks on every run
- The build must pass with no broken links.
- The upload folder must be a `public_html` folder.
- The live `.htaccess` PHP handler must match the build's, so any PHP left on the server keeps running (otherwise nothing changes).
- Afterwards it checks that the home, events, results, contact and Resolution pages answer.

## One-time setup
GitHub → Settings → Secrets and variables → Actions → **Variables** → `PRODUCTION_PATH` = `/home2/<cpanel-user>/public_html`.
The SSH key, host, user and port are shared with staging.

## Before the first publish
- cPanel → **Backup** → download a full **Home Directory** backup (belt and braces).
- Turn off the old SMS inbox webhook in Twilio (`/sms/` is archived by the reset).

## After publishing
Send a contact form test, open a course map (the Mapbox token must allow `ardoradventures.com`), run a photo search, and check Google Analytics Realtime.
