#!/bin/bash
# Puts ../site live on the Pages project lumen-sunshieldwindowfilm. Run build/build.sh first.
# This is a store, not a client site: it has a server part (_worker.js) and a database. The project's settings on Cloudflare
# hold the database, the sealing key and the first password; none of that is in this repo.
# Usage: build/deploy.sh
#        NO_DEPLOY=1 build/deploy.sh   only the checks (the deploy Action runs them before a preview)
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-sunshieldwindowfilm

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build store.json .dev.vars; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
for p in standard premium carbon ceramic shipping contact privacy checkout order pay owner; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
for f in _worker.js _routes.json 404.html sitemap.xml; do [ -f "$SITE/$f" ] || { echo "$f is missing"; exit 1; }; done
if grep -rqE 'EAAA[A-Za-z0-9_-]{20,}|sq0[a-z]{3}-|BEGIN [A-Z ]*PRIVATE KEY' "$SITE"; then echo "a key is in the site"; exit 1; fi

[ -z "${NO_DEPLOY:-}" ] || { echo "checks passed: $SITE"; exit 0; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "SunShield store $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
