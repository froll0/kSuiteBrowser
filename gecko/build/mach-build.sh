#!/bin/bash
# Toolchains, build and package of a prepared source tree: mach-build.sh <source folder>.
# On Windows it runs inside MozillaBuild (C:\mozilla-build\start-shell.bat).
set -euo pipefail
cd "$1"
# Point the build at the real rustc and cargo, not at rustup's proxies: on the macOS runners the rustup found
# first in PATH is another program, and configure's own "rustup which rustc" fails.
if RUSTC_PROXY=$(command -v rustc) && [ -x "$(dirname "$RUSTC_PROXY")/rustup" ]; then
  RUSTUP="$(dirname "$RUSTC_PROXY")/rustup"
  if real=$("$RUSTUP" which rustc 2>/dev/null); then
    export RUSTC="$real" CARGO="$("$RUSTUP" which cargo)"
    echo "rust: $RUSTC"
  fi
fi
./mach --no-interactive bootstrap --application-choice browser
./mach build
./mach package
