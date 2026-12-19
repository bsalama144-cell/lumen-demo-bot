#!/bin/bash
# Puts ../site live on his Pages project, lumen-turciosexoticauto (lumen-turciosexoticauto.pages.dev and turciosexoticauto.com).
# Run build/build.sh first. ../site is the clean copy: it never holds notes.md, CONTENT_PACK.md, client-assets/,
# build/ or a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-turciosexoticauto

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
for p in collision-repair auto-painting bumper-repair-and-install dent-removal detailing privacy texting-terms review \
  services service-areas about our-work reviews what-to-expect contact \
  area/park-city area/north-chicago area/gurnee area/beach-park area/lake-bluff area/lake-forest area/libertyville area/zion area/grayslake area/lindenhurst area/winthrop-harbor area/round-lake; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# once his business number is in build/client.json, his cell must be nowhere; its digits are split here so this file
# holds no copy of it
if [ -n "$(node -e 'process.stdout.write(require(process.argv[1]).phone_tel || "")' "$B/client.json")" ]; then
  grep -rqE --include='*.html' --include='*.js' --include='*.css' --include='*.xml' "946[^0-9]{0,3}7435" "$SITE" && { echo "his cell is in the site"; exit 1; }
fi

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "Turcios Exotic Auto Body Shop finished site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
