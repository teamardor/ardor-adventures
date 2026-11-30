# Publishing to ardoradventures.com

Publishing is manual: GitHub → **Actions** → **Publish to production** → **Run workflow** → type `publish`.
Every push still updates staging automatically; production changes only when you run this.

## What the publish does
1. Builds the site in production mode (fails on broken links).
2. Saves a copy of every live file it is about to replace to `~/site-backups/before-publish-<date>.tar.gz` (outside the website).
3. Stops if the live `.htaccess` PHP handler differs from the build's (so the old PHP tools keep running).
4. Uploads new and changed files. **It never deletes anything**: old pages, the SMS webhook, start lists and other folders stay where they are.
5. Checks that the home, events, results and contact pages answer.

## One-time setup
- GitHub → Settings → Secrets and variables → Actions → **Variables** → `PRODUCTION_PATH` = `/home2/<cpanel-user>/public_html`.
  The SSH key, host, user and port are shared with staging.

## Undo a publish
cPanel → File Manager → `site-backups` → select the backup → **Extract** into `public_html` (it restores only the files that publish replaced). Files that were new in that publish remain; they are harmless, or delete them by hand.

## Before the first publish
- cPanel → **Backup** → download a full **Home Directory** backup (belt and braces).
- After publishing: send a contact form test, open a course map (Mapbox token must allow `ardoradventures.com`), and check Google Analytics Realtime.

## Old site clean-up (after the new site has run for a while)
The publish leaves the old site's files in place. Later, remove what the new site replaced (old `-old` folders, `index-post.html` copies, `assets/includes`, PHP contact form, Perpetua safety receiver) once nothing links to them.
