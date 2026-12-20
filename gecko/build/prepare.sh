#!/bin/bash
# Turns a Firefox source tree into Velo's: branding, Velo's own files (gecko/src), patches (gecko/patches),
# default prefs and the mozconfig. Run from the root of the Firefox source: prepare.sh <Velo repository>
set -euo pipefail
VELO=$(cd "$1" && pwd)
"$VELO/gecko/build/apply-branding.sh" "$VELO"
cp -R "$VELO/gecko/src/." .
for p in "$VELO"/gecko/patches/*.patch; do
  echo "patch: $(basename "$p")"
  patch -p1 --forward --batch < "$p"
done
cat "$VELO/gecko/build/velo-prefs.js" >> browser/branding/velo/pref/firefox-branding.js
cp "$VELO/gecko/build/mozconfig" mozconfig
echo "Velo source ready"
