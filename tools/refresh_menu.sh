#!/bin/bash
# Refresh the dining menu and push it, if anything changed.
#
# Run by a launchd job on this Mac (see tools/com.plate.menu.plist) so the menu
# stays current without needing GitHub Actions. Touches menu.json and nothing
# else — it will never commit your other work.
#
# To stop it:  launchctl unload ~/Library/LaunchAgents/com.plate.menu.plist

set -u
REPO="$HOME/Desktop/bite-by-bite"
LOG="$REPO/.menu-refresh.log"
cd "$REPO" || exit 1

say(){ echo "[$(date '+%Y-%m-%d %H:%M')] $*" >> "$LOG"; }

# Keep the log from growing forever.
[ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 400 ] && tail -100 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"

if ! /usr/bin/python3 tools/fetch_menu.py >> "$LOG" 2>&1; then
  say "fetch failed — keeping the existing menu"
  exit 0
fi

if git diff --quiet -- menu.json; then
  say "no change"
  exit 0
fi

# Only ever stage menu.json, even if other files are dirty.
git stash push --quiet --keep-index -- ':!menu.json' 2>/dev/null
git add menu.json
if git -c user.name="menu-refresh" -c user.email="crouchc30@mail.wlu.edu" \
     commit --quiet -m "Update dining menu $(date -u +%Y-%m-%d)" >> "$LOG" 2>&1; then
  if git push --quiet origin main >> "$LOG" 2>&1; then
    say "pushed updated menu"
  else
    say "commit made but push failed (offline?) — will go out next time"
  fi
fi
git stash pop --quiet 2>/dev/null
exit 0
