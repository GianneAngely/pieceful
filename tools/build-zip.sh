#!/bin/sh
# Builds the itch.io web upload: itch/puzzle-desk-web.zip with index.html at the root and every runtime file
# (game code, Phaser, packs). No prototypes, tests, tools, reports or concept art. Never uploads anything.
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist itch
cp -R index.html src lib packs assets dist/
find dist -name .DS_Store -delete
rm -f itch/puzzle-desk-web.zip
(cd dist && zip -qr -X ../itch/puzzle-desk-web.zip .)
bytes=$(wc -c < itch/puzzle-desk-web.zip | tr -d ' ')
echo "itch/puzzle-desk-web.zip $bytes bytes ($(echo "scale=2; $bytes/1048576" | bc) MB), $(unzip -l itch/puzzle-desk-web.zip | tail -1 | awk '{print $2}') files"
[ "$bytes" -lt 10485760 ] || { echo "ERROR: over itch's 10 MB limit"; exit 1; }
