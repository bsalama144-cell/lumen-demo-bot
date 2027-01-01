#!/usr/bin/env bash
# Every client site's home page: answers 200 over HTTPS, links to his business number, no noindex, robots.txt lets
# Googlebot and Bingbot in. Run by "clients bridge" until
# 1 Jan 2027 (bridge/mirror.mjs says why), and by lumen-clients itself from then on. A new client site: add his domain
# and number here, nowhere else.
# CHATS: a file to write each site's chat to (slug=https://domain, from the chat tag on his home page) for the daily
# question in bridge/chat-ask.mjs. A site with no chat gets a note, not a failure.
set -u
CHATS="${CHATS:-/dev/null}"
cd "$(mktemp -d)"
cat > search_check.py <<'PY'
import os, re, sys, urllib.robotparser
domain = sys.argv[1]
problems, notes = [], []
html = open("page.html", encoding="utf-8", errors="ignore").read()
for tag in re.findall(r"<meta\b[^>]*>", html, re.I):
    name = re.search(r"\bname\s*=\s*[\"']?([\w-]+)", tag, re.I)
    content = re.search(r"\bcontent\s*=\s*[\"']([^\"']*)", tag, re.I)
    if name and name.group(1).lower() in ("robots", "googlebot") and content and "noindex" in content.group(1).lower():
        problems.append("home page has a noindex robots tag")
for line in open("headers.txt", encoding="utf-8", errors="ignore"):
    if line.lower().startswith("x-robots-tag:") and "noindex" in line.lower():
        problems.append("home page sends a noindex X-Robots-Tag header")
if os.path.exists("robots.txt"):
    rp = urllib.robotparser.RobotFileParser()
    rp.parse(open("robots.txt", encoding="utf-8", errors="ignore").read().splitlines())
    home = f"https://{domain}/"
    for bot in ("Googlebot", "Bingbot"):
        if not rp.can_fetch(bot, home):
            problems.append(f"robots.txt blocks {bot}")
    ai = [b for b in ("OAI-SearchBot", "GPTBot", "ClaudeBot", "PerplexityBot") if not rp.can_fetch(b, home)]
    if ai:
        notes.append("robots.txt blocks " + ", ".join(ai))
print("; ".join(problems or notes))
sys.exit(1 if problems else 0)
PY
fail=0
UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
while read -r domain digits; do
  [ -z "$domain" ] && continue
  code=$(curl -sS -L --max-time 20 -A "$UA" -D headers.txt -o page.html -w "%{http_code}" "https://$domain/" 2>err.txt) || code="error: $(head -c 200 err.txt)"
  if [ "$code" != "200" ]; then echo "FAILED: $domain answered $code"; fail=1; continue; fi
  if ! grep -q "tel:+1$digits" page.html; then echo "FAILED: $domain has no tel link to $digits"; fail=1; continue; fi
  rm -f robots.txt
  rcode=$(curl -sS -L --max-time 20 -A "$UA" -o robots.txt -w "%{http_code}" "https://$domain/robots.txt" 2>/dev/null) || rcode="000"
  [ "$rcode" = "200" ] || rm -f robots.txt
  if ! search=$(python3 search_check.py "$domain"); then echo "FAILED: $domain $search"; fail=1; continue; fi
  chat=$(grep -o '<script[^>]*/chat\.js[^>]*>' page.html | grep -o 'data-site="[a-z0-9-]*"' | head -1 | cut -d'"' -f2)
  if [ -n "$chat" ]; then echo "$chat=https://$domain" >> "$CHATS"; else search="${search:+$search; }no chat on the home page"; fi
  if [ -n "$search" ]; then echo "ok: $domain (note: $search)"; else echo "ok: $domain"; fi
done <<'EOF'
tintprosukiah.com 7073135363
smctowing.com 9377095898
turciosexoticauto.com 2244905096
theweldingguys.com 5184259353
suncoastfloors.com 7273143357
lgdepothomeservice.com 7547045833
rehnerconstructionoh.com 3308056079
joetowingandrecovery.com 5027026706
eugenehandymanma.com 7744486279
uvprotectwindowtint.com 9168325692
mckenzieelectricservice.com 9314041500
atlanautoglass.com 9714642609
isimobiledetailing.com 3163484392
carloscleaningservice.com 6606385603
besttiresaz.com 6026446800
firstandbestmechanicalservices.com 4706844733
inlandmobile.com 9862490477
admdiesel.com 3313349482
77lanes.com 7088535971
EOF
exit $fail
