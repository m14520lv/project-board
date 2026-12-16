#!/bin/sh
# Memory and CPU of the Mac app against the same site in a Safari tab (D-172). Run it from Terminal on a Mac:
#   sh mac/measure.sh ["/Applications/Project Board.app"] [minutes, default 10]
# It opens the app, then the site in Safari, and samples each one after 30 s and after the given minutes: the app's own
# process plus the WebKit processes that appeared when it opened (web content, networking, GPU), and the web content
# process the Safari tab added. Memory is resident size in MB; CPU is top's reading over a 5 s window.
set -eu

app=${1:-/Applications/Project Board.app}
minutes=${2:-10}
url=$(/usr/libexec/PlistBuddy -c 'Print :PBStartURL' "$app/Contents/Info.plist")
tmp=$(mktemp -d)
webkit() { ps -axo pid=,comm= | awk '/WebKit\.framework.*com\.apple\.WebKit\./ {print $1}' | sort; }
sample() {  # label pid…
  label=$1
  shift
  total=0
  line=""
  for pid in "$@"; do
    rss=$(ps -o rss= -p "$pid" 2>/dev/null | tr -d ' ') || continue
    cpu=$(top -l 2 -s 5 -pid "$pid" -stats cpu | tail -1 | tr -d ' ')
    name=$(ps -o comm= -p "$pid" | sed 's#.*/##; s/com\.apple\.WebKit\.//')
    line="$line $name $((rss / 1024))MB ${cpu}%;"
    total=$((total + rss))
  done
  echo "$label:$line total $((total / 1024))MB"
}

webkit > "$tmp/before"
start=$(date +%s)
open -n "$app"
until pgrep -x ProjectBoard >/dev/null; do sleep 0.1; done
app_pid=$(pgrep -nx ProjectBoard)
sleep 30
webkit | comm -13 "$tmp/before" - > "$tmp/app"

webkit > "$tmp/before"
open -a Safari "$url"
sleep 30
webkit | comm -13 "$tmp/before" - > "$tmp/safari"

echo "After 30 s"
sample "  Mac app" "$app_pid" $(cat "$tmp/app")
sample "  Safari tab (added)" $(cat "$tmp/safari")
wait_s=$((minutes * 60 - ($(date +%s) - start)))
[ "$wait_s" -gt 0 ] && { echo "Waiting $((wait_s / 60)) min with both idle…"; sleep "$wait_s"; }
echo "After $minutes min"
sample "  Mac app" "$app_pid" $(cat "$tmp/app")
sample "  Safari tab (added)" $(cat "$tmp/safari")
rm -rf "$tmp"
