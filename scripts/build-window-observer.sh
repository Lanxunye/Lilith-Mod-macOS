#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="${1:-$ROOT/.local-state/LilithWindowObserver.app}"
mkdir -p "$TARGET/Contents/MacOS" "$ROOT/.local-state/swift-module-cache"
cp "$ROOT/native/window-observer/Info.plist" "$TARGET/Contents/Info.plist"
for arch in arm64 x86_64; do
    xcrun swiftc -target "$arch-apple-macos14.0" -module-cache-path "$ROOT/.local-state/swift-module-cache" -O -parse-as-library \
        "$ROOT/native/window-observer/WindowObserver.swift" -o "$TARGET/Contents/MacOS/LilithWindowObserver.$arch"
done
xcrun lipo -create "$TARGET/Contents/MacOS/LilithWindowObserver.arm64" "$TARGET/Contents/MacOS/LilithWindowObserver.x86_64" -output "$TARGET/Contents/MacOS/LilithWindowObserver"
rm "$TARGET/Contents/MacOS/LilithWindowObserver.arm64" "$TARGET/Contents/MacOS/LilithWindowObserver.x86_64"
codesign --force --sign - --identifier com.lilith.companion.window-observer "$TARGET"
