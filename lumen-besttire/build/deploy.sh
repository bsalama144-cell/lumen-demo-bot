#!/bin/bash
# Puts ../site live on his Pages project, lumen-besttire (lumen-besttire.pages.dev and besttiresaz.com).
# Run build/build.sh first. ../site is the clean copy: it never holds notes.md, CONTENT_PACK.md, client-assets/,
# build/ or a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-besttire

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
PAGES="new-commercial-tires used-commercial-tires tire-installation-and-balancing tire-repair 24-hour-road-service mobile-tire-service privacy texting-terms review"
# once the page builder has run (build/pages.json), its pages must be there too
[ -f "$B/pages.json" ] && PAGES="$PAGES services service-areas area/laveen area/tolleson area/glendale area/tempe area/guadalupe area/avondale area/goodyear area/litchfield-park area/peoria area/chandler area/mesa area/youngtown area/el-mirage area/scottsdale area/surprise area/gilbert area/buckeye about our-work reviews what-to-expect contact"
for p in $PAGES; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# the name and street of his Google listing (TBW Tires, 627 S 27th Ave) are not his (notes.md, Flags)
grep -rqiE --include='*.html' --include='*.js' --include='*.css' --include='*.xml' "\bTBW\b|627 S(outh)? 27th" "$SITE" && { echo "his Google listing's old name or street is in the site"; exit 1; }
# his cell is the site's number only until his business number is bought (notes.md); after that it must be nowhere.
# The home page's first call link is the site's number (the bridge copy has no client.json). Its digits are split
# here so this file holds no copy of it
MAIN="$(grep -oE 'href="tel:\+[0-9]+"' "$SITE/index.html" | head -1 | grep -oE '\+[0-9]+' || true)"
[ -n "$MAIN" ] || { echo "the home page has no call link"; exit 1; }
if [ "$MAIN" != "+1602""6446800" ]; then
  grep -rqE --include='*.html' --include='*.js' --include='*.css' --include='*.xml' "644[^0-9]{0,3}6800" "$SITE" && { echo "his cell is in the site"; exit 1; }
fi

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "Best Tire LLC site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
