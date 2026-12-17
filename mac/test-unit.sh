#!/bin/sh
# Unit tests for the Mac app's voice logic (D-187): mac/Sources/Logic plus mac/Tests, built into one executable with the
# Command Line Tools (no Xcode, no XCTest) and run. No microphone and no network.
# Usage: npm run mac:unit   (CI: the macOS job)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# shellcheck disable=SC2046
xcrun swiftc -swift-version 5 -Onone -o "$tmp/voice-tests" $(find "$here/Sources/Logic" "$here/Tests" -name '*.swift' | sort)
"$tmp/voice-tests"
