# Staging site: one-time setup

Staging is a private copy of the new site at **https://staging.ardoradventures.com**, updated automatically every time a change is pushed to GitHub. It is hidden from search engines (noindex + robots.txt) and shows a yellow "Staging preview" strip.

How it works: GitHub Actions (`.github/workflows/deploy-staging.yml`) builds the site in staging mode and uploads it to the staging folder on HostGator over SFTP. The live site is never touched: the upload refuses any folder whose name doesn't contain "staging".

You do steps 1–4 once (about 15 minutes). Passwords and keys stay with you: they go into cPanel and GitHub, never into this project.

## 1. Create the subdomain (cPanel)
1. cPanel → **Domains** (or **Subdomains**) → create **staging.ardoradventures.com**.
2. Note its **document root**, e.g. `/home/<cpanel-user>/staging.ardoradventures.com` (cPanel shows the folder; your full home path is on the cPanel home page under "Home Directory").
3. cPanel → **SSL/TLS Status** → run **AutoSSL** so the subdomain gets HTTPS (can take a few minutes).

## 2. Password-protect it (optional, recommended)
1. cPanel → **Directory Privacy** → open the staging folder → tick **Password protect this directory**, name it "Ardor staging", save, then create a user and password.
2. Note the password file path. cPanel keeps it at
   `/home/<cpanel-user>/.htpasswds/staging.ardoradventures.com/passwd` (on some HostGator servers the home folder is `/home2/` or `/home3/`: use the "Home Directory" shown on the cPanel home page)
   (File Manager → show hidden files → `.htpasswds` to confirm). The build re-adds the protection on every upload.

## 3. Create a deploy key (cPanel → SSH Access)
1. cPanel → **SSH Access** → **Manage SSH Keys** → **Generate a New Key**: name `github-staging`, type RSA. HostGator requires a key password: note it, it goes into GitHub as `STAGING_SSH_PASSPHRASE` (the deploy unlocks its own temporary copy of the key).
2. Back in Manage SSH Keys, find `github-staging` under Public Keys → **Manage** → **Authorize**.
3. Under Private Keys → `github-staging` → **View/Download** → copy the whole private key text (from `-----BEGIN` to `END ... KEY-----`). You paste it into GitHub in the next step; don't save it anywhere else.
4. SSH must be enabled for your HostGator account; on shared plans the SSH port is **2222**. If SSH Access isn't in cPanel, ask HostGator support to enable SSH.

## 4. Add the settings to GitHub
github.com/teamardor/ardor-adventures → **Settings** → **Secrets and variables** → **Actions**.

**Secrets** tab → New repository secret:

| Name | Value |
|---|---|
| `STAGING_SSH_KEY` | the private key from step 3 |
| `STAGING_HOST` | your server's host name (cPanel home page → "Server Information", or `ardoradventures.com`) |
| `STAGING_USER` | your cPanel username (cPanel home page → "Current User"; not the Directory Privacy user) |
| `STAGING_SSH_PASSPHRASE` | the key password from step 3 |
| `MAPBOX_PUBLIC_TOKEN` | the Mapbox `pk.` token (in `.secrets/mapbox.json` on the workstation) |

**Variables** tab → New repository variable:

| Name | Value |
|---|---|
| `STAGING_URL` | `https://staging.ardoradventures.com` |
| `STAGING_PATH` | the document root from step 1 |
| `STAGING_PORT` | `2222` |
| `STAGING_HTPASSWD` | the password file path from step 2 (leave out if you skipped it) |

## 5. First deploy
GitHub → **Actions** → **Deploy to staging** → **Run workflow**. After that it runs on its own after every push. Open https://staging.ardoradventures.com and check it.

## Notes
- The contact form accepts messages from the staging address too, so you can test it there.
- The old PHP pages (contact.php, SMS, newsletter) are not on staging; they stay on the live site until replaced.
- Build staging locally: `SITE_ENV=staging SITE_URL=https://staging.ardoradventures.com OUT_DIR=.cache/staging node build/build.js`.
