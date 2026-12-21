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
# Windows runners have Visual Studio 2026, whose C++ library (MSVC 14.52) asks for Clang 22; Firefox ESR's
# clang is older. Firefox downloads its own Visual Studio tools at bootstrap and sets INCLUDE and LIB to
# them, but the Rust crates that compile C++ (cc) look the system's Visual Studio up by themselves and add
# its headers. In CI only, hide it once the bootstrap is done: cc then keeps Firefox's environment.
case "$(uname -s)" in
  MINGW*|MSYS*)
    if [ "${GITHUB_ACTIONS:-}" = true ] && [ -d "/c/Program Files/Microsoft Visual Studio" ]; then
      mv "/c/Program Files/Microsoft Visual Studio" "/c/Program Files/Microsoft Visual Studio (hidden for Velo)"
      echo "System Visual Studio hidden for the build"
    fi ;;
esac
# Fewer parallel jobs and a lower priority where asked (VELO_JOBS): on the 4-core Linux runners a full-speed
# build starves the runner's own agent, which then loses contact with GitHub.
# (nice only on Linux and macOS: in MozillaBuild it starts mach without the environment.)
if [ -n "${VELO_JOBS:-}" ]; then
  case "$(uname -s)" in
    MINGW*|MSYS*) ./mach build -j"$VELO_JOBS" ;;
    *) nice -n 10 ./mach build -j"$VELO_JOBS" ;;
  esac
else
  ./mach build
fi
# Windows, with a certificate (VELO_WIN_PFX): the files are signed before packaging, so the zip and the
# installer carry them signed; then the installer itself.
case "$(uname -s)" in
  MINGW*|MSYS*) "$(dirname "$0")/windows-sign.sh" obj-velo/dist/bin ;;
esac
./mach package
case "$(uname -s)" in
  MINGW*|MSYS*) "$(dirname "$0")/windows-sign.sh" obj-velo/dist/velo-*.installer.exe ;;
esac
