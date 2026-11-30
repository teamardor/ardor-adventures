#!/usr/bin/env bash
# Production publishing over SFTP (HostGator has no shell access, so everything is sftp/lftp).
# Called by .github/workflows/deploy-production.yml:  deploy/publish.sh <preview|update|reset|rollback> [stamp]
# Needs env: HOST USER PORT REMOTE (public_html) HOMEDIR STAMP, key at ~/.ssh/deploy_key, built site in dist/.
# Nothing here deletes site files: a reset MOVES the old site to ~/old-site-<stamp>/.
set -euo pipefail

KEY="$HOME/.ssh/deploy_key"
SFTP_OPTS=(-i "$KEY" -P "${PORT:-2222}" -o BatchMode=yes -o ConnectTimeout=20 -o UserKnownHostsFile="$HOME/.ssh/known_hosts")
KEEP_FILE=deploy/site-keep.txt

# run an sftp batch file; HostGator refuses connections that come too fast, so wait and retry on "connection refused"
sftp_batch() {
  local batch="$1" out i
  for i in 1 2 3 4 5 6; do
    if out=$(sftp "${SFTP_OPTS[@]}" -b "$batch" "$USER@$HOST" 2>&1); then printf '%s\n' "$out"; return 0; fi
    if grep -qiE 'connect to host|Connection (refused|reset|closed)|kex_exchange' <<<"$out" && ! grep -q '^sftp> ' <<<"$out"; then
      echo "  (server refused the connection, waiting 30s, attempt $i)" >&2; sleep 30; continue
    fi
    printf '%s\n' "$out" >&2; return 1
  done
  echo "::error::The server kept refusing connections"; return 1
}
batch() { local f; f=$(mktemp); cat > "$f"; sftp_batch "$f"; }

# names directly inside a remote folder (hidden ones too), one per line, sorted
list_dir() {
  printf -- '-ls -1a "%s"\n' "$1" | batch | tr -d '\r' | grep -v '^sftp>' | sed 's#.*/##' | grep -vxE '\.|\.\.|' | LC_ALL=C sort -u || true
}

lftp_put() {  # lftp_put <local dir> <remote dir>
  lftp -e "set sftp:connect-program 'ssh -a -x -i $KEY -o UserKnownHostsFile=$HOME/.ssh/known_hosts'; \
    set net:max-retries 6; set net:reconnect-interval-base 30; set net:timeout 30; \
    mirror --reverse --parallel=2 '$1' '$2'; quit" -u "$USER," -p "${PORT:-2222}" "sftp://$HOST"
}

keep_list() { { echo .well-known; echo cgi-bin; echo .htpasswds; grep -vE '^\s*(#|$)' "$KEEP_FILE" 2>/dev/null || true; } | sed 's/\s*$//' | LC_ALL=C sort -u; }

plan() {  # writes live.txt new.txt keep.txt move.txt kept.txt
  list_dir "$REMOTE" > live.txt
  (cd dist && ls -1A) | LC_ALL=C sort -u > new.txt
  keep_list > keep.txt
  LC_ALL=C comm -23 live.txt keep.txt > move.txt
  LC_ALL=C comm -12 live.txt keep.txt > kept.txt
}

case "${1:-}" in
preview)
  plan
  echo "=== public_html today: $(wc -l < live.txt) entries"
  echo "--- a reset would MOVE these to ~/old-site-<date>/ ($(wc -l < move.txt)):"; sed 's/^/  MOVE  /' move.txt
  echo "--- and KEEP these in place ($(wc -l < kept.txt)):"; sed 's/^/  KEEP  /' kept.txt
  echo "--- then move the new site in ($(wc -l < new.txt)):"; paste -sd ' ' new.txt
  echo "::notice::Preview only, nothing changed: $(wc -l < move.txt) entries would be archived, $(wc -l < kept.txt) kept. The full list is in the log of this step."
  ;;

update)
  mkdir -p before
  (cd dist && find . -type f | sed 's#^\./##') | while IFS= read -r f; do
    mkdir -p "before/$(dirname "$f")"; printf -- '-get "%s/%s" "before/%s"\n' "$REMOTE" "$f" "$f"
  done > get.batch
  sftp_batch get.batch > /dev/null || true
  find before -type d -empty -delete
  tar -czf "before-publish-$STAMP.tar.gz" -C before .
  printf -- '-mkdir "%s/site-backups"\nput "before-publish-%s.tar.gz" "%s/site-backups/before-publish-%s.tar.gz"\n' "$HOMEDIR" "$STAMP" "$HOMEDIR" "$STAMP" | batch > /dev/null
  echo "::notice::Backup of the $(find before -type f | wc -l) replaced files: ~/site-backups/before-publish-$STAMP.tar.gz"
  lftp_put dist/ "$REMOTE"
  ;;

reset)
  # 1. new site next to the live one (no downtime)
  lftp_put dist/ "$HOMEDIR/new-site-$STAMP"
  # 2. plan, and save the plan on the server first so a rollback knows exactly what was meant to move
  plan
  echo "Archiving $(wc -l < move.txt) entries, keeping $(wc -l < kept.txt)"
  cp move.txt reset-plan.txt
  printf 'mkdir "%s/old-site-%s"\nput reset-plan.txt "%s/old-site-%s/.reset-plan"\n' "$HOMEDIR" "$STAMP" "$HOMEDIR" "$STAMP" | batch > /dev/null
  # 3. the swap: old out, new in, in one connection (seconds)
  {
    while IFS= read -r e; do printf 'rename "%s/%s" "%s/old-site-%s/%s"\n' "$REMOTE" "$e" "$HOMEDIR" "$STAMP" "$e"; done < move.txt
    while IFS= read -r e; do printf 'rename "%s/new-site-%s/%s" "%s/%s"\n' "$HOMEDIR" "$STAMP" "$e" "$REMOTE" "$e"; done < new.txt
    printf -- '-rmdir "%s/new-site-%s"\n' "$HOMEDIR" "$STAMP"
  } > swap.batch
  if ! sftp_batch swap.batch > swap.log; then
    echo "::error::The swap stopped part-way; putting the old site back automatically."
    if STAMP="$STAMP-undo" bash "$0" rollback "$STAMP"; then
      echo "::error::Nothing published: the old site is back in place. The new site was parked in ~/rolled-back-$STAMP-undo."
    else
      echo "::error::Automatic restore failed too. Run this workflow in rollback mode with stamp $STAMP."
    fi
    exit 1
  fi
  echo "::notice::Old site archived to ~/old-site-$STAMP ($(wc -l < move.txt) entries). Undo: rollback mode, stamp $STAMP"
  ;;

rollback)
  OLD_STAMP="${2:-}"; [ -n "$OLD_STAMP" ] || { echo "::error::Give the reset's stamp"; exit 1; }
  OLD="$HOMEDIR/old-site-$OLD_STAMP"
  printf -- '-get "%s/.reset-plan" plan.txt\n' "$OLD" | batch > /dev/null || true
  [ -s plan.txt ] || { echo "::error::No reset plan found in $OLD"; exit 1; }
  LC_ALL=C sort -u plan.txt -o plan.txt
  list_dir "$OLD" | grep -vx '.reset-plan' > archived.txt || true
  list_dir "$REMOTE" > live.txt
  (cd dist && ls -1A) | LC_ALL=C sort -u > new.txt
  # what is live now and came from the new site:
  #  - a name whose old version is in the archive (so the live one must be new), or
  #  - a new-site name that was never planned to move (so it only exists because the new site put it there)
  { LC_ALL=C comm -12 live.txt archived.txt; LC_ALL=C comm -23 new.txt plan.txt | LC_ALL=C comm -12 - live.txt; } | LC_ALL=C sort -u > out.txt
  {
    printf 'mkdir "%s/rolled-back-%s"\n' "$HOMEDIR" "$STAMP"
    while IFS= read -r e; do printf 'rename "%s/%s" "%s/rolled-back-%s/%s"\n' "$REMOTE" "$e" "$HOMEDIR" "$STAMP" "$e"; done < out.txt
    while IFS= read -r e; do printf 'rename "%s/%s" "%s/%s"\n' "$OLD" "$e" "$REMOTE" "$e"; done < archived.txt
  } > back.batch
  sftp_batch back.batch > /dev/null
  echo "::notice::Restored $(wc -l < archived.txt) old entries; moved $(wc -l < out.txt) new ones to ~/rolled-back-$STAMP"
  ;;

*) echo "usage: publish.sh preview|update|reset|rollback [stamp]"; exit 2 ;;
esac
