#!/bin/bash
# Puts ../site live on his Pages project, lumen-lgdepotappliances (lumen-lgdepotappliances.pages.dev, and his domain
# once it is attached). Run it only after build/ship.sh and build/build.sh passed. ../site is the clean copy: it never holds
# CONTENT_PACK.md, notes.md, build/ or client-assets/, and it never gets a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-lgdepotappliances

[ -f "$SITE/index.html" ] || { echo "no built site: run build/ship.sh, then build/build.sh"; exit 1; }
for f in CONTENT_PACK.md notes.md robots.txt client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "LG Depot site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
