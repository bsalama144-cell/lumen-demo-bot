#!/bin/bash
# Puts ../site live on the Pages project lumen-blackoutwindowtinting. Run build/build.sh first.
# Usage: build/deploy.sh
#        NO_DEPLOY=1 build/deploy.sh   only the checks (the deploy Action runs them before a preview)
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-blackoutwindowtinting

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build site.json reviews.json; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
for p in services car-window-tinting truck-and-suv-tinting ceramic-tint mobile-tinting south-carolina-tint-law \
  about our-work reviews what-to-expect contact review; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }

[ -z "${NO_DEPLOY:-}" ] || { echo "checks passed: $SITE"; exit 0; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "Blackout Window Tinting $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
