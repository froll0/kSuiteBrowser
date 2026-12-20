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
# Windows runners have Visual Studio 2026, whose C++ library (MSVC 14.52) asks for Clang 22; Firefox ESR's clang
# is older. The Rust crates that compile C++ find that Visual Studio by themselves: clang-cl reads extra options
# from _CL_, and this macro turns off only the library's version check.
case "$(uname -s)" in
  MINGW*|MSYS*) export _CL_="-D_ALLOW_COMPILER_AND_STL_VERSION_MISMATCH" ;;
esac
./mach --no-interactive bootstrap --application-choice browser
./mach build
./mach package
