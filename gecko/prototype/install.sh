#!/bin/bash
# Puts the Velo prototype into an official Firefox: install.sh <Firefox folder>
# (the folder of the firefox executable; on macOS Firefox.app/Contents/Resources).
set -euo pipefail
G=$(cd "$(dirname "$0")/.." && pwd)
D=$1
cp "$G/prototype/velo.cfg" "$D/"
mkdir -p "$D/defaults/pref" "$D/distribution" "$D/velo"
cp "$G/prototype/defaults/pref/velo-autoconfig.js" "$D/defaults/pref/"
# Read after Firefox's own defaults (unlike defaults/pref), so Velo's win where both set a pref.
mkdir -p "$D/browser/defaults/preferences"
cp "$G/build/velo-prefs.js" "$D/browser/defaults/preferences/velo-prefs.js"
cp "$G/prototype/distribution/"* "$D/distribution/"
cp "$G/src/browser/base/content/velo/"* "$D/velo/"
echo "Velo prototype installed in $D"
