#!/bin/bash
# Puts ../site live on his Pages project, lumen-uvprotectauto (lumen-uvprotectauto.pages.dev, and uvprotectwindowtint.com once
# it is added). Run build/build.sh first. ../site is the clean copy: it never holds notes.md, build/ or a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-uvprotectauto

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in notes.md CONTENT_PACK.md robots.txt _headers client-assets build; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
for p in auto-window-tint home-and-business-tint paint-protection-film vehicle-wraps tint-removal custom-vinyl-graphics review \
  services service-areas about our-work reviews what-to-expect contact \
  area/elk-grove area/rancho-cordova area/west-sacramento area/galt area/folsom area/citrus-heights area/davis area/roseville; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] && [ -f "$SITE/sitemap.xml" ] || { echo "404.html or sitemap.xml is missing"; exit 1; }
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "UV Protect finished site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
