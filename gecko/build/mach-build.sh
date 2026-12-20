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
# Windows runners have Visual Studio 2026, whose newest C++ library (MSVC 14.52) asks for Clang 22; Firefox
# ESR's clang is older. Firefox itself uses the MSVC 14.50 it packs from the same Visual Studio, but the Rust
# crates that compile C++ (cc) look Visual Studio up by themselves and take its default version: make that 14.50.
case "$(uname -s)" in
  MINGW*|MSYS*)
    for vc in /c/Program\ Files/Microsoft\ Visual\ Studio/*/*/VC; do
      ver=$(ls "$vc/Tools/MSVC" 2>/dev/null | grep '^14\.50\.' | sort -V | tail -1 || true)
      if [ -n "$ver" ]; then
        echo "$ver" > "$vc/Auxiliary/Build/Microsoft.VCToolsVersion.default.txt"
        echo "MSVC default in $vc: $ver"
      fi
    done ;;
esac
./mach --no-interactive bootstrap --application-choice browser
# Fewer parallel jobs and a lower priority where asked (VELO_JOBS): on the 4-core Linux runners a full-speed
# build starves the runner's own agent, which then loses contact with GitHub.
if [ -n "${VELO_JOBS:-}" ]; then
  nice -n 10 ./mach build -j"$VELO_JOBS"
else
  ./mach build
fi
./mach package
