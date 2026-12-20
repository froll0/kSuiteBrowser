#!/bin/bash
# Gives a Firefox source tree Velo's name and icons, starting from Mozilla's "unofficial" branding.
# Run from the root of the Firefox source: apply-branding.sh <path of the Velo repository>
set -euo pipefail
VELO=$1
B=browser/branding/velo
rm -rf "$B"
cp -R browser/branding/unofficial "$B"
# perl rather than sed -i: the same on Linux, macOS (BSD sed) and Windows (MozillaBuild).
perl -pi -e 's/^MOZ_APP_DISPLAYNAME=.*/MOZ_APP_DISPLAYNAME=Velo/; s/^MOZ_MACBUNDLE_ID=.*/MOZ_MACBUNDLE_ID=velo/' "$B/configure.sh"
perl -pi -e 's/^(-brand-(shorter|short|shortcut|full|product)-name) = .*/$1 = Velo/; s/^-vendor-short-name = .*/-vendor-short-name = Velo/' "$B/locales/en-US/brand.ftl"
perl -pi -e 's/^brand(Shorter|Short|Full)Name=.*/brand$1Name=Velo/' "$B/locales/en-US/brand.properties"
perl -pi -e 's#https://nightly.mozilla.org#https://github.com/froll0/kSuiteBrowser/releases#' "$B/pref/firefox-branding.js"
# Velo's icons (gecko/branding: Linux PNGs, the Windows .ico, the macOS .icns), made from build/icon.png.
cp "$VELO"/gecko/branding/*.png "$VELO"/gecko/branding/*.ico "$VELO"/gecko/branding/*.icns "$B/"
grep -q 'Velo' "$B/locales/en-US/brand.ftl"
echo "Velo branding in $B"
