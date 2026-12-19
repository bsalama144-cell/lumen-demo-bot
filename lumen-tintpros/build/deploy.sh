#!/bin/bash
# Puts ../site live on his Pages project, lumen-tintpros (lumen-tintpros.pages.dev and tintprosukiah.com).
# Run build/build.sh first. ../site is the clean copy: it never holds notes.md, build/ or a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-tintpros

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
for p in window-tinting headlight-restoration house-tinting commercial-tinting car-tinting privacy texting-terms review \
  services service-areas about our-work reviews what-to-expect contact \
  area/talmage area/calpella area/redwood-valley area/hopland area/potter-valley area/willits area/boonville area/upper-lake area/cloverdale area/nice area/philo area/lakeport; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# his cell must be nowhere (Baraa, 2026-11-24); its digits are split here so this file holds no copy of it
grep -rqE --include='*.html' --include='*.js' --include='*.css' --include='*.xml' "272[^0-9]?9353" "$SITE" && { echo "his cell is in the site"; exit 1; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "Tint Pros finished site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
