#!/bin/sh
# Builds the itch.io web upload: itch/pieceful-web.zip with index.html at the root and every runtime file
# (game code, Phaser, packs). No prototypes, tests, tools, reports or concept art. Never uploads anything.
set -e
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist itch
cp -R index.html src lib packs assets dist/
find dist -name .DS_Store -delete
# Flow art the game does not use is left out: the wood table texture, the finish/wall frame and the café wall shelf things stay
find dist/assets/art -type f ! -name desk-wood.jpg ! -name frame.webp ! -name plant.webp ! -name mug.webp ! -name cat.webp ! -name cake.webp -delete
rm -f itch/pieceful-web.zip
(cd dist && zip -qr -X ../itch/pieceful-web.zip .)
bytes=$(wc -c < itch/pieceful-web.zip | tr -d ' ')
echo "itch/pieceful-web.zip $bytes bytes ($(echo "scale=2; $bytes/1048576" | bc) MB), $(unzip -l itch/pieceful-web.zip | tail -1 | awk '{print $2}') files"
[ "$bytes" -lt 10485760 ] || { echo "ERROR: over itch's 10 MB limit"; exit 1; }
