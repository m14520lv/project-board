#!/bin/sh
# Tests mac/build.sh (D-172): builds into a temp folder and checks the bundle, its Info.plist, both architectures, the
# ad-hoc signature, the zip (the app and "Read me first.txt" in a "Project Board" folder), the size, a fork's URL, and
# bad input. With PB_SMOKE_URL it also launches the app on that
# page and waits for the board to render.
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
fi
echo "mac/test-build.sh: all checks passed ($((size / 1024)) KB zip, $archs)"
