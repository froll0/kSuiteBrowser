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
# Every image of the branding folder drawn again from Velo's logo (gecko/branding/velo, by make-branding.mjs):
# icons, about dialog, private window, Windows tiles, installer, macOS disk image. appicon/ is the source of
# the macOS asset catalog (Assets.car), compiled on a Mac by the build workflow.
(cd "$VELO/gecko/branding/velo" && find . -type f ! -path './appicon/*') | while read -r f; do
  mkdir -p "$B/$(dirname "$f")"
  cp "$VELO/gecko/branding/velo/$f" "$B/$f"
done
# The Windows installer: Velo's name, publisher and links (Windows shows them in the installed apps).
perl -pi -e 's|^(!define BrandFullName(Internal)?\s+).*|$1"Velo"|;
              s|^(!define CompanyName\s+).*|$1"Velo"|;
              s|^(!define URLInfoAbout\s+).*|$1"https://github.com/froll0/kSuiteBrowser"|;
              s|^(!define HelpLink\s+).*|$1"https://github.com/froll0/kSuiteBrowser/blob/main/docs/FAQ.md"|;
              s|^(!define URL(StubDownload\w+\|ManualDownload)\s+).*|$1"https://github.com/froll0/kSuiteBrowser/releases"|;
              s|^(!define URLSystemRequirements\s+).*|$1"https://github.com/froll0/kSuiteBrowser/blob/main/README.md"|' "$B/branding.nsi"
grep -q '^!define CompanyName *"Velo"' "$B/branding.nsi"
# Firefox's own product names in its menus and pages become Velo's (toolkit's branding terms). External
# products (Mozilla VPN, Thunderbird, Pocket…) keep their names: Velo turns their promotions off.
perl -pi -e 's/^(-firefox-home-brand-name) = .*/$1 = Velo Home/;
              s/^(-firefoxview-brand-name) = .*/$1 = Velo View/;
              s/^(-firefoxlabs-brand-name) = .*/$1 = Velo Labs/;
              s/^(-firefox-suggest-brand-name) = .*/$1 = Velo Suggest/;
              s/^(-translations-brand-name) = .*/$1 = Velo Translations/;
              s/^(-screenshots-brand-name) = .*/$1 = Velo Screenshots/;
              s/^(-profiler-brand-name) = .*/$1 = Profiler/' toolkit/locales/en-US/toolkit/branding/brandings.ftl
grep -q '^-firefoxview-brand-name = Velo View' toolkit/locales/en-US/toolkit/branding/brandings.ftl
grep -q 'Velo' "$B/locales/en-US/brand.ftl"
echo "Velo branding in $B"
