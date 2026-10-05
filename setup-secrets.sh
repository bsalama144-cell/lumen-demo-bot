#!/bin/bash
# One-time: paste each key when asked (input is hidden). Sets GitHub Actions secrets and Worker secrets. Nothing is written to disk.
set -e
REPO=bsalama144-cell/lumen-demo-bot
cd "$(dirname "$0")/worker"
ask() { printf '%s: ' "$1" >&2; read -rs v; echo >&2; [ -n "$v" ] || { echo "skipped $1" >&2; return 1; }; REPLY_VALUE="$v"; }
gh_set() { printf '%s' "$2" | gh secret set "$1" -R "$REPO" >/dev/null && echo "GitHub secret $1 set"; }
wr_set() { printf '%s' "$2" | npx --yes wrangler@4 secret put "$1" >/dev/null 2>&1 && echo "Worker secret $1 set"; }

echo "1/5 Claude plan token (run 'claude setup-token' first and copy what it prints)"
ask CLAUDE_CODE_OAUTH_TOKEN && gh_set CLAUDE_CODE_OAUTH_TOKEN "$REPLY_VALUE"
echo "2/5 Cloudflare API token (Pages Edit + Workers Scripts Edit)"
ask CLOUDFLARE_API_TOKEN && gh_set CLOUDFLARE_API_TOKEN "$REPLY_VALUE"
echo "3/5 GoHighLevel Private Integration token"
ask GHL_TOKEN && { gh_set GHL_TOKEN "$REPLY_VALUE"; wr_set GHL_TOKEN "$REPLY_VALUE"; }
echo "4/5 Apify API token"
ask APIFY_TOKEN && { gh_set APIFY_TOKEN "$REPLY_VALUE"; wr_set APIFY_TOKEN "$REPLY_VALUE"; }
echo "5/5 GitHub fine-grained token for the Worker (only lumen-demo-bot, Contents read and write)"
ask GITHUB_TOKEN && wr_set GITHUB_TOKEN "$REPLY_VALUE"
echo "done"
