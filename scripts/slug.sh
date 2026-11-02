#!/bin/bash
# Today's slug rule, in one place. Usage: scripts/slug.sh <baseSlug> <contactId> <city>   (reads demos-site/)
# A slug already used by another contact, or by an existing client, gets the city (or the contact id's end) added.
SLUG="$1"
if [ -f "demos-site/$SLUG/.contact" ] && [ "$(cat "demos-site/$SLUG/.contact")" != "$2" ]; then
  C=$(echo "$3" | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9')
  [ -n "$C" ] || C=$(echo "$2" | tr 'A-Z' 'a-z' | tail -c 5)
  SLUG="$(echo "$SLUG$C" | cut -c1-30)"
fi
echo "$SLUG"
