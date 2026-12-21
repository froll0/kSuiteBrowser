#!/bin/bash
# Signs Velo.app as Mozilla signs Firefox (taskcluster/config.yml, mac-signing): the helper apps with
# their entitlements, then the other binaries, then the app with the browser's (gecko/build/macos/),
# all with the hardened runtime. Then builds the disk image, and with an Apple account notarizes it.
#   macos-sign.sh <Velo.app> <output.dmg>
# Signing identity: a "Developer ID Application" certificate in the keychain, named by VELO_SIGN_IDENTITY;
# without one, ad-hoc (no certificate: macOS warns on first opening, as for unsigned apps).
# Notarization: APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID (with a Developer ID only).
set -euo pipefail
APP=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
DMG=$2
ENT=$(cd "$(dirname "$0")/macos" && pwd)
ID=${VELO_SIGN_IDENTITY:--}
sign() {
  local ent=$1; shift
  local args=(--force --options runtime --sign "$ID")
  if [ "$ID" != "-" ]; then args+=(--timestamp); fi
  if [ -n "$ent" ]; then args+=(--entitlements "$ENT/$ent"); fi
  codesign "${args[@]}" "$@"
}
shopt -s nullglob
sign plugin-container.xml "$APP/Contents/MacOS/plugin-container.app"
if [ -e "$APP/Contents/MacOS/media-plugin-helper.app" ]; then sign media-plugin-helper.xml "$APP/Contents/MacOS/media-plugin-helper.app"; fi
for f in "$APP"/Contents/MacOS/{crashhelper,gpu-helper.app,XUL,pingsender,nmhproxy} "$APP"/Contents/MacOS/*.dylib \
         "$APP"/Contents/Resources/gmp-clearkey/*/*.dylib "$APP"/Contents/Frameworks/ChannelPrefs.framework; do
  if [ -e "$f" ]; then sign "" "$f"; fi
done
sign browser.xml "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
codesign --display --entitlements - "$APP" | head -20

# The disk image: the app and a link to Applications.
STAGE=$(mktemp -d)
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
rm -f "$DMG"
hdiutil create -volname Velo -srcfolder "$STAGE" -ov -format UDZO "$DMG"
rm -rf "$STAGE"
if [ "$ID" != "-" ]; then
  codesign --force --timestamp --sign "$ID" "$DMG"
  if [ -n "${APPLE_ID:-}" ] && [ -n "${APPLE_APP_SPECIFIC_PASSWORD:-}" ] && [ -n "${APPLE_TEAM_ID:-}" ]; then
    xcrun notarytool submit "$DMG" --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait
    xcrun stapler staple "$DMG"
  fi
fi
echo "Signed ($([ "$ID" = "-" ] && echo ad-hoc || echo "$ID")): $DMG"
