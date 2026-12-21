# Velo's branding for Velo on Gecko

`velo/` holds every image of Firefox's branding folder (`browser/branding/<name>`), drawn again from Velo's logo
(`build/icon.svg`, `build/icon-small.svg`) in the same sizes and formats: application icons (PNG, `.ico`,
`.icns`), the about dialog's logo and wordmark, the private window's icons, the Windows tiles (`msix/`), the
installer's bitmaps and background, the macOS disk image's background. `gecko/build/apply-branding.sh` copies
them over the "unofficial" branding the fork starts from, so no Mozilla image remains.

`velo/appicon/` is the source of the macOS asset catalog (`Assets.car`), compiled with Xcode's `actool` on a
Mac by the build workflow.

To draw them again (after a change of the logo), from the repository root:

    node gecko/build/make-branding.mjs     # needs npm ci at the root, ImageMagick and png2icns
