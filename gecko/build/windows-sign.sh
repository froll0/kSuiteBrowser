#!/bin/bash
# Signs Velo's Windows files with signtool: windows-sign.sh <file or folder>...
# (a folder: every .exe and .dll in it, except Microsoft's runtime, already signed by Microsoft).
# The certificate: VELO_WIN_PFX (a .pfx file) and VELO_WIN_PFX_PASSWORD; without it, nothing is signed.
set -euo pipefail
if [ -z "${VELO_WIN_PFX:-}" ]; then
  echo "No certificate: Windows files stay unsigned"
  exit 0
fi
TOOL=$(ls -d "/c/Program Files (x86)/Windows Kits/10/bin/"*/x64/signtool.exe | sort -V | tail -1)
files=()
for p in "$@"; do
  if [ -d "$p" ]; then
    while IFS= read -r f; do files+=("$(cygpath -w "$f")"); done < <(
      find "$p" -type f \( -iname '*.exe' -o -iname '*.dll' \) \
        ! -iname 'vcruntime*' ! -iname 'msvcp*' ! -iname 'api-ms-*' ! -iname 'ucrtbase*' | sort)
  else
    files+=("$(cygpath -w "$p")")
  fi
done
echo "signtool: $TOOL (${#files[@]} files)"
# No conversion of the /options into paths by the shell.
MSYS2_ARG_CONV_EXCL='*' MSYS_NO_PATHCONV=1 "$TOOL" sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 \
  /f "$(cygpath -w "$VELO_WIN_PFX")" /p "$VELO_WIN_PFX_PASSWORD" "${files[@]}"
# The chain up to a trusted root: only for a real certificate (the throwaway one of test_signing has none).
if [ "${VELO_WIN_PFX_TEST:-}" != 1 ]; then
  MSYS2_ARG_CONV_EXCL='*' MSYS_NO_PATHCONV=1 "$TOOL" verify /pa "${files[0]}"
fi
