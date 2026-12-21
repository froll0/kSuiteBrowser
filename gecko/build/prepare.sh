#!/bin/bash
# Turns a Firefox source tree into Velo's: branding, Velo's own files (gecko/src), patches (gecko/patches),
# default prefs and the mozconfig. Run from the root of the Firefox source: prepare.sh <Velo repository>
set -euo pipefail
VELO=$(cd "$1" && pwd)
"$VELO/gecko/build/apply-branding.sh" "$VELO"
cp -R "$VELO/gecko/src/." .
# Velo's built-in extension (gecko/extension): built with Node, its files go where jar.mn takes them.
(cd "$VELO/gecko/extension" && npm ci --no-audit --no-fund && node build.mjs)
rm -rf browser/extensions/velo/extension
cp -R "$VELO/gecko/extension/dist" browser/extensions/velo/extension
for p in "$VELO"/gecko/patches/*.patch; do
  echo "patch: $(basename "$p")"
  patch -p1 --forward --batch < "$p"
done
cat "$VELO/gecko/build/velo-prefs.js" >> browser/branding/velo/pref/firefox-branding.js
# Velo's own version (gecko/VERSION), compared by the update notice with the release tags gecko-vX.Y.Z.
echo "pref(\"velo.version\", \"$(tr -d '[:space:]' < "$VELO/gecko/VERSION")\");" >> browser/branding/velo/pref/firefox-branding.js
cp "$VELO/gecko/build/mozconfig" mozconfig
echo "Velo source ready"
