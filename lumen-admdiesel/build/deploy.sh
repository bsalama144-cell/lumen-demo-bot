#!/bin/bash
# Puts ../site live on his Pages project, lumen-admdiesel (lumen-admdiesel.pages.dev and, once bought, admdiesel.com).
# Run build/build.sh first. ../site is the clean copy: it never holds notes.md, CONTENT_PACK.md, client-assets/,
# build/ or a robots.txt.
# Usage: build/deploy.sh
#        NO_DEPLOY=1 build/deploy.sh   only the checks (the deploy Action runs them before a preview)
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-admdiesel

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
# the page for mechanics is not in this list: client.json "mechanics_page" takes it off and puts it back
PAGES="roadside-truck-repair diesel-engine-repair truck-computer-diagnostics dpf-def-scr-repair truck-electrical-repair brake-and-suspension-repair truck-tire-service transmission-and-drivetrain-repair trailer-repair truck-ac-repair mobile-welding truck-maintenance services about our-work reviews what-to-expect contact privacy texting-terms review"
for p in $PAGES; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
S=(--include='*.html' --include='*.js' --include='*.css' --include='*.xml' --include='*.json')
grep -rqiE "${S[@]}" 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# what is kept off his site is searched for by build.sh, not here: this file is copied to the public bridge repo
# his cell is the site's number only until his business number is bought (notes.md); after that it must be nowhere.
# The home page's first call link is the site's number (the bridge copy has no client.json). Its digits are split
# here so this file holds no copy of it
MAIN="$(grep -oE 'href="tel:\+[0-9]+"' "$SITE/index.html" | head -1 | grep -oE '\+[0-9]+' || true)"
[ -n "$MAIN" ] || { echo "the home page has no call link"; exit 1; }
if [ "$MAIN" != "+1630""2153984" ]; then
  grep -rqE "${S[@]}" "215[^0-9]{0,3}3984" "$SITE" && { echo "his cell is in the site"; exit 1; }
fi

[ -z "${NO_DEPLOY:-}" ] || { echo "checks passed: $SITE"; exit 0; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "ADM Diesel site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
