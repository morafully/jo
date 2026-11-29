#!/bin/sh
# Builds Jo.app with the system Swift toolchain: ./mac/build.sh [destination.app]
set -eu
here=$(cd "$(dirname "$0")" && pwd)
app=${1:-"$here/build/Jo.app"}
# A rebuilt bundle is new to macOS: its first launch waits on Gatekeeper, which asks Apple online (0.3 s, up to
# 3 s when that stalls). Unchanged sources keep the bundle as it is.
sum=$(cat "$here/Jo.swift" "$here/icon.png" "$here/build.sh" | shasum -a 256 | cut -d' ' -f1)
if [ -x "$app/Contents/MacOS/Jo" ] && [ "$(cat "$app/Contents/Resources/source.sha256" 2>/dev/null)" = "$sum" ]; then
  echo "unchanged $app"
  exit 0
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/Jo.app/Contents/MacOS" "$tmp/Jo.app/Contents/Resources"
xcrun swiftc -O -o "$tmp/Jo.app/Contents/MacOS/Jo" "$here/Jo.swift" -framework Cocoa -framework WebKit
# The icon is one 1024 px drawing (a green felt "jo" with an amber paper star peeking out from behind the o, on warm paper) filling the square, scaled to each size an
# iconset holds: macOS 26 rounds the corners itself, and puts an icon that brings its own margin in a grey frame.
mkdir -p "$tmp/Jo.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$here/icon.png" --out "$tmp/Jo.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$here/icon.png" --out "$tmp/Jo.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$tmp/Jo.iconset" -o "$tmp/Jo.app/Contents/Resources/Jo.icns"
cat > "$tmp/Jo.app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>dev.jo.app</string>
  <key>CFBundleName</key><string>Jo</string>
  <key>CFBundleDisplayName</key><string>Jo</string>
  <key>CFBundleExecutable</key><string>Jo</string>
  <key>CFBundleIconFile</key><string>Jo</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
PLIST
echo "$sum" > "$tmp/Jo.app/Contents/Resources/source.sha256"
codesign --force --sign - "$tmp/Jo.app" >/dev/null 2>&1
mkdir -p "$(dirname "$app")"
rm -rf "$app"
mv "$tmp/Jo.app" "$app"
echo "built $app"
