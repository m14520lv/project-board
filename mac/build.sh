#!/bin/sh
# Builds "Project Board.app" (D-172, voice D-187) with the Command Line Tools alone: no Xcode project, no signing identity.
# Usage: npm run mac:build   (or: sh mac/build.sh)
#   PB_APP_URL  the hosted board the app opens (default: this repo's Pages site). A fork sets its own.
#   PB_REPO     owner/repo for the Help menu (default: m14520lv/project-board)
#   PB_OUT      output folder (default: mac/build)
# Output: $PB_OUT/Project Board.app and $PB_OUT/Project-Board-mac.zip, a universal (Apple silicon + Intel) app,
# ad-hoc signed, so macOS asks once before the first open (README: "Get the Mac app"). The zip holds a "Project Board"
# folder with the app and "Read me first.txt", the first-open steps.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
url=${PB_APP_URL:-https://m14520lv.github.io/project-board/}
repo=${PB_REPO:-m14520lv/project-board}
out=${PB_OUT:-$here/build}
version=$(tr -d ' \n' < "$here/VERSION")
build=$(git -C "$here" rev-list --count HEAD 2>/dev/null || echo 1)

case "$url" in
  https://*/ | http://localhost*/ | http://127.0.0.1*/) ;;
  *) echo "mac/build.sh: PB_APP_URL must be an https URL ending in / (got $url)" >&2; exit 1 ;;
esac

# io.github.<owner>.<repo> for https://<owner>.github.io/<repo>/: the host reversed, then the path, so each fork's app
# keeps its own storage and settings.
host=$(printf '%s' "$url" | sed -E 's#^[a-z]+://([^/:]+).*#\1#')
path=$(printf '%s' "$url" | sed -E 's#^[a-z]+://[^/]+/?##; s#/$##')
rev=$(printf '%s' "$host" | tr '.' '\n' | sed '1!G;h;$!d' | paste -sd. -)
bundle_id=$(printf '%s%s' "$rev" "${path:+.$path}" | tr '/' '.' | tr -c 'A-Za-z0-9.\n-' '-' | tr 'A-Z' 'a-z')

app="$out/Project Board.app"
rm -rf "$app" "$out/Project-Board-mac.zip" "$out/obj"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$out/obj"

# Every Swift file under Sources/ (main.swift, the voice files, VoicePanel/, Logic/; D-187), in a stable order.
sources=$(find "$here/Sources" -name '*.swift' | LC_ALL=C sort)
for arch in arm64 x86_64; do
  # shellcheck disable=SC2086
  xcrun swiftc -Osize -swift-version 5 -target "$arch-apple-macos13.0" \
    -framework Cocoa -framework WebKit -framework SwiftUI -framework AVFoundation -framework Speech \
    -framework ServiceManagement -framework Carbon -framework Security \
    -o "$out/obj/ProjectBoard-$arch" $sources
done
lipo -create -output "$app/Contents/MacOS/ProjectBoard" "$out/obj/ProjectBoard-arm64" "$out/obj/ProjectBoard-x86_64"
strip -x "$app/Contents/MacOS/ProjectBoard"

esc() { printf '%s' "$1" | sed 's/[&|\\]/\\&/g'; }
sed -e "s|@BUNDLE_ID@|$(esc "$bundle_id")|g" -e "s|@VERSION@|$(esc "$version")|g" -e "s|@BUILD@|$(esc "$build")|g" \
  -e "s|@START_URL@|$(esc "$url")|g" -e "s|@HELP_URL@|$(esc "https://github.com/$repo#get-the-mac-app")|g" \
  "$here/Info.plist" > "$app/Contents/Info.plist"
plutil -lint -s "$app/Contents/Info.plist"
printf 'APPL????' > "$app/Contents/PkgInfo"

iconset="$out/obj/AppIcon.iconset"
mkdir -p "$iconset"
for size in 16 32 128 256 512; do
  sips -z $size $size "$here/AppIcon-1024.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  double=$((size * 2))
  sips -z $double $double "$here/AppIcon-1024.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o "$app/Contents/Resources/AppIcon.icns"

# Ad-hoc: no Developer ID exists for this app. Apple silicon needs a signature to run at all; this one binds the
# Info.plist and icon to the binary, but Gatekeeper still asks once (README).
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict "$app"

rm -rf "$out/obj"
help_url="https://github.com/$repo#get-the-mac-app"
stage="$out/zip/Project Board"
rm -rf "$out/zip" && mkdir -p "$stage"
ditto "$app" "$stage/Project Board.app"
sed "s|@HELP_URL@|$(esc "$help_url")|g" "$here/Read me first.txt" > "$stage/Read me first.txt"
if grep -q '@[A-Z_]*@' "$stage/Read me first.txt"; then echo "mac/build.sh: unfilled placeholder in Read me first.txt" >&2; exit 1; fi
(cd "$out/zip" && ditto -c -k --sequesterRsrc --keepParent "Project Board" "../Project-Board-mac.zip")
rm -rf "$out/zip"
echo "Built $app ($bundle_id, $version) for $url"
du -sh "$app" "$out/Project-Board-mac.zip"
