#!/bin/bash
# Usage: scripts/demos-deploy.sh <saved demos> <out> <wrangler's options>   env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
# Puts a folder of saved demos up as a Cloudflare Pages site, the same way build-demo.yml's ship job puts up the demos site.
set -euo pipefail
rm -rf "$2" && mkdir "$2"
rsync -a --exclude .git --exclude .contact --exclude .pics-own --exclude README.md --exclude _library "$1/" "$2/"
cp -R site-root/. "$2/"
node scripts/site-files.mjs "$1" "$2"
CLOUDFLARE_API_TOKEN="$(printf '%s' "$CLOUDFLARE_API_TOKEN" | tr -d '[:space:]')" npx --yes wrangler@4 pages deploy "$2" "${@:3}"
