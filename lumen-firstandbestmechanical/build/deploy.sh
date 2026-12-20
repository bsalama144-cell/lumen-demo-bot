#!/bin/bash
# Puts ../site live on his Pages project, lumen-firstandbestmechanical (lumen-firstandbestmechanical.pages.dev and firstandbestmechanicalservices.com).
# Run build/build.sh first. ../site is the clean copy: it never holds notes.md, CONTENT_PACK.md, client-assets/,
# build/ or a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-firstandbestmechanical

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
PAGES="ac-repair heating-repair hvac-installation hvac-maintenance plumbing-fixtures remodeling privacy texting-terms review"
# Our work and Reviews wait for his job photos and reviews (notes.md, deploy-map "without")
# once the page builder has run (build/pages.json), its pages must be there too
[ -f "$B/pages.json" ] && PAGES="$PAGES services service-areas area/lawrenceville area/dacula area/snellville area/duluth area/suwanee area/lilburn area/loganville area/buford area/norcross area/tucker area/stone-mountain area/peachtree-corners area/alpharetta area/conyers area/sandy-springs area/decatur area/roswell area/atlanta area/marietta area/douglasville about what-to-expect contact"
for p in $PAGES; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# his cell must be nowhere; its digits are split here so this file holds no copy of it
grep -rqE --include='*.html' --include='*.js' --include='*.css' --include='*.xml' "406[^0-9]{0,3}9165" "$SITE" && { echo "his cell is in the site"; exit 1; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "First and Best Mechanical Services finished site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
