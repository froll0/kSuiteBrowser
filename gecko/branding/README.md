Velo's icons for the Gecko build, copied over Mozilla's "unofficial" branding by `gecko/build/apply-branding.sh`.
Made from `build/icon.png`:

    for s in 16 22 24 32 48 64 128 256; do convert build/icon.png -resize ${s}x${s} gecko/branding/default$s.png; done
    cp build/icon.ico gecko/branding/firefox64.ico
    png2icns gecko/branding/firefox.icns <16, 32, 128, 256 and 512 px PNGs>
