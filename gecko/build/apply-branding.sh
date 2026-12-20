#!/bin/bash
# Gives a Firefox source tree Velo's name and icons, starting from Mozilla's "unofficial" branding.
# Run from the root of the Firefox source: apply-branding.sh <path of the Velo repository>
set -euo pipefail
VELO=$1
B=browser/branding/velo
rm -rf "$B"
cp -R browser/branding/unofficial "$B"
sed -i -e 's/^MOZ_APP_DISPLAYNAME=.*/MOZ_APP_DISPLAYNAME=Velo/' -e 's/^MOZ_MACBUNDLE_ID=.*/MOZ_MACBUNDLE_ID=velo/' "$B/configure.sh"
sed -i -E -e 's/^(-brand-(shorter|short|shortcut|full|product)-name) = .*/\1 = Velo/' -e 's/^-vendor-short-name = .*/-vendor-short-name = Velo/' "$B/locales/en-US/brand.ftl"
sed -i -E 's/^brand(Shorter|Short|Full)Name=.*/brand\1Name=Velo/' "$B/locales/en-US/brand.properties"
sed -i 's#https://nightly.mozilla.org#https://github.com/froll0/kSuiteBrowser/releases#' "$B/pref/firefox-branding.js"
for size in 16 22 24 32 48 64 128 256; do
  if [ -f "$B/default$size.png" ]; then convert "$VELO/build/icon.png" -resize "${size}x${size}" "$B/default$size.png"; fi
done
grep -q 'Velo' "$B/locales/en-US/brand.ftl"
echo "Velo branding in $B"
