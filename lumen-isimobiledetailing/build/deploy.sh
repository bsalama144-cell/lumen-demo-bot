#!/bin/bash
# Puts ../site live on his Pages project, lumen-isimobiledetailing (lumen-isimobiledetailing.pages.dev and isimobiledetailing.com).
# Run build/build.sh first. ../site is the clean copy: it never holds notes.md, CONTENT_PACK.md, client-assets/,
# build/ or a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-isimobiledetailing

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
PAGES="interior-detailing exterior-detailing full-detail seat-and-carpet-shampoo engine-bay-detailing privacy texting-terms review"
# once the page builder has run (build/pages.json), its pages must be there too
[ -f "$B/pages.json" ] && PAGES="$PAGES services service-areas area/wichita area/goddard area/andover about our-work reviews what-to-expect contact"
for p in $PAGES; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# his cell must be nowhere; its digits are split here so this file holds no copy of it
grep -rqE --include='*.html' --include='*.js' --include='*.css' --include='*.xml' "272[^0-9]{0,3}6083" "$SITE" && { echo "his cell is in the site"; exit 1; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "ISI Mobile Detailing finished site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
