#!/usr/bin/env bash
set -euo pipefail

# Builds a Universal 2 (Apple Silicon arm64 + Intel x86_64) macOS .app bundle
# for Pulse Analytics with zero external dependencies.

ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/dist"
BUILD="$ROOT/.build"
APP="$DIST/Pulse Analytics.app"
SDK="$(DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun --show-sdk-path --sdk macosx 2>/dev/null || xcrun --show-sdk-path --sdk macosx)"
SWIFTC="$(DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcrun --find swiftc 2>/dev/null || xcrun --find swiftc)"

rm -rf "$BUILD" "$APP"
mkdir -p "$BUILD" "$APP/Contents/MacOS" "$APP/Contents/Resources"

SOURCES=(
  "$ROOT/Sources/Models.swift"
  "$ROOT/Sources/KeychainStore.swift"
  "$ROOT/Sources/PulseAPI.swift"
  "$ROOT/Sources/PulseViewModel.swift"
  "$ROOT/Sources/LoginView.swift"
  "$ROOT/Sources/WebDashboardView.swift"
  "$ROOT/Sources/DashboardViews.swift"
  "$ROOT/Sources/PulseApp.swift"
)

echo "==> Compiling arm64 (Apple Silicon)..."
"$SWIFTC" \
  -O -parse-as-library \
  -target arm64-apple-macosx14.0 \
  -sdk "$SDK" \
  -module-name PulseAnalytics \
  -framework SwiftUI -framework Charts -framework WebKit -framework Security -framework AppKit \
  "${SOURCES[@]}" \
  -o "$BUILD/PulseAnalytics-arm64"

echo "==> Compiling x86_64 (Intel)..."
"$SWIFTC" \
  -O -parse-as-library \
  -target x86_64-apple-macosx14.0 \
  -sdk "$SDK" \
  -module-name PulseAnalytics \
  -framework SwiftUI -framework Charts -framework WebKit -framework Security -framework AppKit \
  "${SOURCES[@]}" \
  -o "$BUILD/PulseAnalytics-x86_64"

echo "==> Merging Universal 2 binary with lipo..."
lipo -create \
  "$BUILD/PulseAnalytics-arm64" \
  "$BUILD/PulseAnalytics-x86_64" \
  -output "$APP/Contents/MacOS/PulseAnalytics"

cp "$ROOT/Info.plist" "$APP/Contents/Info.plist"

if [ -x "$ROOT/make-icon.sh" ]; then
  "$ROOT/make-icon.sh" "$APP/Contents/Resources/AppIcon.icns"
fi

echo "==> Ad-hoc signing Universal app bundle..."
codesign --force --deep --sign - "$APP"

echo "==> Verifying Universal architectures..."
lipo -info "$APP/Contents/MacOS/PulseAnalytics"
file "$APP/Contents/MacOS/PulseAnalytics"
echo "Built: $APP"
