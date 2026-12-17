#!/bin/sh
# Tests mac/build.sh (D-172): builds into a temp folder and checks the bundle, its Info.plist, both architectures, the
# ad-hoc signature, the zip (the app and "Read me first.txt" in a "Project Board" folder), the size, a fork's URL, and
# bad input. With PB_SMOKE_URL it also launches the app on that
# page and waits for the board to render, then (D-187) launches it as a login launch would (menu bar only) and plays
# the scripted voice session (mac/Tests/voice-script.json) through the real panel with no mic, bridge, or network.
# Usage: npm run mac:test   (CI: the macOS job)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail() { echo "mac/test-build.sh: $*" >&2; exit 1; }
plist() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist"; }

PB_OUT="$tmp/up" PB_APP_URL="" PB_REPO="" sh "$here/build.sh" >/dev/null
app="$tmp/up/Project Board.app"
[ -x "$app/Contents/MacOS/ProjectBoard" ] || fail "no executable"
[ -s "$app/Contents/Resources/AppIcon.icns" ] || fail "no icon"
[ "$(cat "$app/Contents/PkgInfo")" = "APPL????" ] || fail "PkgInfo"
[ "$(plist "$app" CFBundleIdentifier)" = "io.github.m14520lv.project-board" ] || fail "bundle id: $(plist "$app" CFBundleIdentifier)"
[ "$(plist "$app" PBStartURL)" = "https://m14520lv.github.io/project-board/" ] || fail "start URL"
[ "$(plist "$app" CFBundleShortVersionString)" = "$(tr -d ' \n' < "$here/VERSION")" ] || fail "version"
[ "$(plist "$app" LSMinimumSystemVersion)" = "13.0" ] || fail "minimum macOS"
[ "$(plist "$app" PBHelpURL)" = "https://github.com/m14520lv/project-board#get-the-mac-app" ] || fail "help URL"
plist "$app" CFBundleVersion | grep -Eq '^[0-9]+$' || fail "build number"
if grep -q '@[A-Z_]*@' "$app/Contents/Info.plist"; then fail "unfilled placeholder in Info.plist"; fi
plist "$app" NSMicrophoneUsageDescription | grep -q 'voice shortcut' || fail "no microphone usage string"
plist "$app" NSSpeechRecognitionUsageDescription | grep -q 'on this Mac' || fail "no speech recognition usage string"

archs=$(lipo -archs "$app/Contents/MacOS/ProjectBoard")
case "$archs" in *arm64*) ;; *) fail "no arm64 slice ($archs)" ;; esac
case "$archs" in *x86_64*) ;; *) fail "no x86_64 slice ($archs)" ;; esac
codesign --verify --strict "$app" || fail "signature does not verify"
codesign -dv "$app" 2>&1 | grep -q 'Signature=adhoc' || fail "not ad-hoc signed"

zip="$tmp/up/Project-Board-mac.zip"
unzip -l "$zip" | grep -q ' Project Board/Project Board.app/Contents/MacOS/ProjectBoard$' || fail "zip lacks the app in its Project Board folder"
unzip -l "$zip" | grep -q ' Project Board/Read me first.txt$' || fail "zip lacks Read me first.txt next to the app"
size=$(stat -f %z "$zip")
[ "$size" -lt 2000000 ] || fail "zip is $size bytes; the wrapper should stay tiny"
mkdir "$tmp/unzipped" && ditto -x -k "$zip" "$tmp/unzipped"
codesign --verify --strict "$tmp/unzipped/Project Board/Project Board.app" || fail "the unzipped app's signature does not verify"
readme="$tmp/unzipped/Project Board/Read me first.txt"
grep -q '^1\. .*Applications' "$readme" || fail "Read me first: step 1"
grep -q 'Click Done' "$readme" || fail "Read me first: Done, not Move to Trash"
grep -q 'Privacy & Security' "$readme" && grep -q 'Open Anyway' "$readme" || fail "Read me first: Open Anyway in Privacy & Security"
grep -q 'macOS 14 or earlier: Control-click' "$readme" || fail "Read me first: the older macOS path"
grep -q "isn't signed by Apple yet, so macOS asks once" "$readme" || fail "Read me first: why"
grep -q '^More help: https://github.com/m14520lv/project-board#get-the-mac-app$' "$readme" || fail "Read me first: help link"
if grep -q '@[A-Z_]*@' "$readme"; then fail "unfilled placeholder in Read me first.txt"; fi

# A fork: its own site, its own bundle id (so its own storage), its own Help link.
PB_OUT="$tmp/fork" PB_APP_URL="https://Some-One.github.io/my-board/" PB_REPO="Some-One/my-board" sh "$here/build.sh" >/dev/null
fork="$tmp/fork/Project Board.app"
[ "$(plist "$fork" CFBundleIdentifier)" = "io.github.some-one.my-board" ] || fail "fork bundle id: $(plist "$fork" CFBundleIdentifier)"
[ "$(plist "$fork" PBStartURL)" = "https://Some-One.github.io/my-board/" ] || fail "fork start URL"
[ "$(plist "$fork" PBHelpURL)" = "https://github.com/Some-One/my-board#get-the-mac-app" ] || fail "fork help URL"
unzip -p "$tmp/fork/Project-Board-mac.zip" "Project Board/Read me first.txt" | grep -q '^More help: https://github.com/Some-One/my-board#get-the-mac-app$' || fail "fork Read me first help link"

# Only an https site (or a local one for testing) ending in /.
for bad in "http://example.com/" "https://example.com/board" "javascript:alert(1)//"; do
  if PB_OUT="$tmp/bad" PB_APP_URL="$bad" sh "$here/build.sh" >/dev/null 2>&1; then fail "accepted PB_APP_URL=$bad"; fi
done

if [ -n "${PB_SMOKE_URL:-}" ]; then
  PB_START_URL="$PB_SMOKE_URL" PB_TEST_STORE=$(uuidgen) "$app/Contents/MacOS/ProjectBoard" --smoke | tee "$tmp/smoke.log"
  grep -q '"ready":true' "$tmp/smoke.log" || fail "smoke: the board did not render"
  grep -q 'ProjectBoardMac/' "$tmp/smoke.log" || fail "smoke: no Mac app token in the user agent"
  grep -q 'menus: Project Board,File,Edit,View,Window,Help' "$tmp/smoke.log" || fail "smoke: menus"
  grep -q '"mac":{"version":"[0-9.]*","voice":true}' "$tmp/smoke.log" || fail "smoke: window.projectBoardMac before the page's scripts"
  grep -q 'status menu: Start Voice,Open Board,Voice Settings…,Open at Login,Quit Project Board' "$tmp/smoke.log" || fail "smoke: menu bar menu"
  grep -q 'smoke voice: __pbVoice cards [0-9]' "$tmp/smoke.log" || fail "smoke: the board never offered window.__pbVoice to the app"
  grep -q 'smoke voice: snapshot cards field yes' "$tmp/smoke.log" || fail "smoke: the board doesn't offer snapshot, focusedField, and insertText (§20.6, §20.7)"

  # A login launch: the menu bar icon only, no window, the board not loaded.
  PB_START_URL="$PB_SMOKE_URL" PB_TEST_STORE=$(uuidgen) PB_MENUBAR=1 "$app/Contents/MacOS/ProjectBoard" > "$tmp/menubar.log" 2>&1 &
  pid=$!
  sleep 4
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  grep -q 'menubar: no window' "$tmp/menubar.log" || fail "menu bar launch: $(cat "$tmp/menubar.log")"
  grep -q 'status menu: Start Voice' "$tmp/menubar.log" || fail "menu bar launch: no status menu"

  # The scripted voice session: live words, refining, two actions, Send, Undo toast, Add, onboarding.
  PB_VOICE_SCRIPT="$here/Tests/voice-script.json" "$app/Contents/MacOS/ProjectBoard" > "$tmp/voice.log" 2>&1 &
  pid=$!
  for _ in $(seq 1 60); do grep -q 'voice script: done' "$tmp/voice.log" && break; sleep 0.5; done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  for line in 'voice: listening' 'voice: phase listening words 25' 'voice: refining' 'voice: review 2' 'voice: sent' \
    'voice: phase review words 24 items 1' 'voice: phase onboarding' 'voice script: done'; do
    grep -q "$line" "$tmp/voice.log" || { cat "$tmp/voice.log"; fail "voice script: no '$line'"; }
  done

  # §20.6–§20.9: dictation into a board field, an answer and its jump, an older bridge's 404, a thread reply, and the
  # history file (0600, out of backups, gone when cleared).
  PB_VOICE_SCRIPT="$here/Tests/voice-extras.json" "$app/Contents/MacOS/ProjectBoard" > "$tmp/extras.log" 2>&1 &
  pid=$!
  for _ in $(seq 1 120); do grep -q 'voice script: done' "$tmp/extras.log" && break; sleep 0.5; done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  for line in 'voice: dictating item' 'voice: typed' 'voice: answer 2' 'voice: jump c-launch' \
    'voice: notice Asking about your board needs a newer bridge' 'voice: card slack thread in #launch' \
    'voice: card slack to Pat Kim reply not found' 'voice: sent thread' 'voice: history 4' \
    'voice: history file 600 no-backup entries 4 typed 1' 'voice: history file 600 no-backup entries 3 typed 1' 'voice: reuse' \
    'voice: history cleared' 'voice: history file none' 'voice: history 0' 'voice script: done'; do
    grep -q "$line" "$tmp/extras.log" || { cat "$tmp/extras.log"; fail "voice extras script: no '$line'"; }
  done
  if grep -q 'Sounds good\|receipt email\|due today' "$tmp/extras.log"; then fail "voice extras script: a transcript or message reached the log"; fi

  # No live client. The script asserts counts and states itself, including no replay on reconnect,
  # an explicitly selected correction, blocked empty send, Undo, and the full inactivity interval.
  PB_VOICE_BRIDGE=fake PB_VOICE_SCRIPT="$here/Tests/voice-recovery.json" "$app/Contents/MacOS/ProjectBoard" > "$tmp/recovery.log" 2>&1 &
  pid=$!
  for _ in $(seq 1 180); do
    grep -q 'voice script: done\|assertion failed' "$tmp/recovery.log" && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  grep -q 'voice script: done' "$tmp/recovery.log" || { cat "$tmp/recovery.log"; fail "voice recovery"; }
  if grep -q 'Schedule a meeting\|The demo is ready\|Send a text' "$tmp/recovery.log"; then fail "voice recovery: logged speech"; fi
fi
echo "mac/test-build.sh: all checks passed ($((size / 1024)) KB zip, $archs)"
