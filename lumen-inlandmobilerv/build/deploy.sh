#!/bin/bash
# Puts ../site live on the client's Pages project, lumen-inlandmobilerv (lumen-inlandmobilerv.pages.dev and
# inlandmobile.com). Run build/build.sh first. ../site is the clean copy: it never holds notes.md, CONTENT_PACK.md,
# client-assets/, build/ or a robots.txt.
# Usage: build/deploy.sh
#        NO_DEPLOY=1 build/deploy.sh   only the checks (the deploy Action runs them before a preview)
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-inlandmobilerv

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
PAGES="rv-slide-out-repair rv-roof-repair rv-electrical-repair rv-plumbing-and-gas-repair rv-water-damage-repair rv-awning-and-body-repair rv-ac-and-heater-repair rv-upgrades-and-custom-work rv-oil-change services service-areas area/nampa area/boise area/meridian area/caldwell area/kuna area/mountain-home area/ontario about our-work reviews what-to-expect contact privacy texting-terms review"
for p in $PAGES; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
S=(--include='*.html' --include='*.js' --include='*.css' --include='*.xml' --include='*.json')
grep -rqiE "${S[@]}" 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# what is kept off the site is searched for by build.sh, not here: this file is copied to the public bridge repo
MAIN="$(grep -oE 'href="tel:\+[0-9]+"' "$SITE/index.html" | sort -u)"
[ "$MAIN" = 'href="tel:+19862490477"' ] || { echo "the home page's call links are not the business number: $MAIN"; exit 1; }

[ -z "${NO_DEPLOY:-}" ] || { echo "checks passed: $SITE"; exit 0; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "Inland Mobile RV Repair site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
