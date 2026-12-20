#!/bin/bash
# Toolchains, build and package of a prepared source tree: mach-build.sh <source folder>.
# On Windows it runs inside MozillaBuild (C:\mozilla-build\start-shell.bat).
set -euo pipefail
cd "$1"
./mach --no-interactive bootstrap --application-choice browser
./mach build
./mach package
