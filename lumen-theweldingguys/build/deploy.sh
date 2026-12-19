#!/bin/bash
# Puts ../site live on his Pages project, lumen-theweldingguys (lumen-theweldingguys.pages.dev, and his own web address
# once it is attached). Run it only after build/build.sh passed, and only after Baraa says deploy. ../site is the clean
# copy: it never holds CONTENT_PACK.md, notes.md, build/ or client-assets/, and it never gets a robots.txt.
# Usage: build/deploy.sh
set -euo pipefail
B="$(cd "$(dirname "$0")" && pwd)"
C="$(dirname "$B")"
SITE="$C/site"
PROJECT=lumen-theweldingguys

[ -f "$SITE/index.html" ] || { echo "no built site: run build/build.sh first"; exit 1; }
for f in CONTENT_PACK.md notes.md robots.txt client-assets build _old-onepage-2026-11-16; do
  [ -e "$SITE/$f" ] && { echo "$f is in the site folder: it must never deploy"; exit 1; }
done
for p in frame-repair common-handyman-services repair-services small-welding-jobs welding-repairs welding-services privacy texting-terms review services about our-work reviews what-to-expect contact; do
  [ -f "$SITE/$p/index.html" ] || { echo "the $p page is missing"; exit 1; }
done
[ -f "$SITE/404.html" ] || { echo "404.html is missing"; exit 1; }
grep -rqiE 'web[3]forms' "$SITE" && { echo "the old demo form service is in the site"; exit 1; }
# his own web address since 2026-11-23: the noindex header came out (noindex is only on the review page and the 404, in
# their own pages), and the sitemap goes with every deploy
[ -e "$SITE/_headers" ] && { echo "_headers is in the site: its noindex header came out at launch (notes.md)"; exit 1; }
[ -f "$SITE/sitemap.xml" ] || { echo "sitemap.xml is missing"; exit 1; }
# his old number must be nowhere (Baraa, 2026-11-23); its digits are split here so this file holds no copy of it
grep -rqE "616[^0-9]?3336" "$SITE" && { echo "his old number is in the site"; exit 1; }

# wrangler runs from an empty folder: in a folder with files it may set up a Worker instead of using the Pages project
W="$(mktemp -d)"
cd "$W"
npx --yes wrangler@4 pages deploy "$SITE" --project-name "$PROJECT" --branch main --commit-dirty=true --commit-message "The Welding Guy's site $(date +%Y-%m-%d)"
rm -rf "$W"
echo "deployed: https://$PROJECT.pages.dev"
