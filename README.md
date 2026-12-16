# 🧩 Pieceful

A **cozy jigsaw café for your browser or your computer**. Pick a soft pencil-style picture or a photo of your own, cut it into anything from 12 to 1000 thick cardboard pieces, and put it together on a quiet table with a wooden box, sorting trays and lo-fi music. No timer on screen unless you want one, no score to beat, nothing to install unless you want the app.

**[▶ Play Pieceful on itch.io](https://gianneangely.itch.io/pieceful)**: free, right in your browser. Windows, macOS and Linux apps are on the same page.

![Pieceful: a half-finished jigsaw of a cat barista in a wooden box, with loose pieces, a sleeping cat and a mug of cocoa on the table](docs/banner.jpg)

<p align="center">
  <img src="docs/gameplay.gif" alt="The last pieces of a puzzle click into place, the wooden frame drops in and the finish card opens" width="720">
</p>

## How to play

1. Press **Play** for today's puzzle, or pick a picture and choose how many pieces you want.
2. Drag the pieces into the wooden box. A piece that belongs there, or next to another piece, clicks into place, and joined pieces move together.
3. Lost? Press **Peek** to open the picture, or let **Tidy** and **Edges** sort the table for you.
4. When the last piece is in, the picture gets a wooden frame. Hang it on your café wall and pick the next one.

Your puzzle is saved on your device as you go, so you can close the tab and carry on later.

## A picture a day

![The home screen with today's puzzle, the stamps of the week and the pictures](docs/home.jpg)

The **daily puzzle** is the same picture with the same cut for everyone on that day. Finish it for a stamp on the week, and come back tomorrow to keep the streak going.

## Sixteen pictures, or your own

![All sixteen pictures: eight from Cozy café and eight from Desk life](docs/pictures.jpg)

- **Cozy café**: a pastel storefront, a cake counter, a cat barista, a rainy window and more
- **Desk life**: a sunny study desk, craft supplies, a cat asleep on a stack of books and more
- **Your photo**: use any picture from your device. It is never uploaded to a server. It only leaves your device if you open a shared table with it, and then it goes straight to the people at that table

Everything is open from the start.

## Cut it your way

![The options step: a rainy café window with the cut lines drawn over it, at 154 pieces](docs/options.jpg)

Before you start you see the real cut lines on the picture, how many pieces you will get and how sharp they will be. Drag the box to crop the picture.

- **12 to 1000 pieces**, in a classic or a round shape
- **Hard mode**: the pieces start turned
- **Mystery puzzle**: no preview, so you find out what it is as you go

## A tidy table

![A 99-piece puzzle half done, with edge pieces and colours sorted into wooden trays](docs/play.jpg)

- **Sort trays**: from 48 pieces, wooden trays for edges, colours and extras stand next to the box. Show or hide each one, or all of them at once
- **Organize**: line up the loose pieces, shuffle them, send them to any side of the table, or make them glow
- **Pocket**: right-click to carry up to five pieces with the cursor
- **The cup** fills up with coffee as the puzzle comes together
- **Eleven tables**: lilac, sage, navy, green felt, linen, wood and more, or any colour you like

## Frame it and hang it

| Finished | The café wall |
| --- | --- |
| ![The finish card under the framed Night café picture](docs/finish.jpg) | ![The café wall with six framed pictures](docs/cafe-wall.jpg) |

The seams melt away, a frame drops in and the confetti goes off. Watch a **time-lapse** of how you built it, save the picture, or see it on the **café wall** next to everything else you have finished.

## Together

Open a **private table** and share its code, or a **public table** that anyone can join from the lobby. Everyone builds the same puzzle live, with named cursors and little emotes. There are no accounts and no game server: the players connect to each other directly over WebRTC, and public Nostr relays are only used to find each other. Some networks and VPNs block that kind of connection.

## Phones too

![Pieceful on a phone: home, a puzzle with trays, and the finish card](docs/phone.jpg)

On a phone the tools move to a bar within reach of your thumb, at the bottom in portrait and on the right in landscape. A piece you hold floats above your fingertip so you can see where it goes. Pinch to zoom. Up to 200 pieces is comfortable; above that the game warns you that they get very tiny.

## Settings

- **Sound**: six lo-fi tracks in a little player, with separate volumes for music and effects
- **Controls**: tap to pick up and tap again to put down, move the table when you carry a piece to the edge, change every shortcut
- **Display**: English or Bahasa Indonesia, three text sizes, reduced motion, confetti, piece shadows, timer
- **Puzzle**: table colour, piece shape, easy snap, faint picture in the box, sort trays

## Controls

- **Drag**: move a piece, or the table
- **Wheel, pinch or + / -**: zoom
- **Arrow keys**: move the table
- **P**: open the picture. Hold **Space** to see it in the box
- **O / K**: organize or shuffle the pieces outside the box
- **E / C**: edge pieces to the Edges tray, colours to the Colours tray
- **H**: show or hide the trays
- **R / X**: make the loose pieces glow, find the centre
- **N / T**: new puzzle, play together
- **Right-click**: pocket a piece
- **Double-click or double-tap**: turn a piece in hard mode

## Download

All builds are free on the [itch.io page](https://gianneangely.itch.io/pieceful). The apps are the same game and work without internet; only Together needs it.

| Platform | Get it | First start |
| --- | --- | --- |
| Browser, desktop or phone | Play on the itch.io page | Nothing to install |
| Windows 10 or newer (64-bit) | ZIP | Unzip and open Pieceful. If SmartScreen appears, click **More info**, then **Run anyway** |
| macOS 13 or newer (Apple silicon and Intel) | ZIP | Unzip and open the app. If macOS cannot verify it, go to System Settings, Privacy & Security, and click **Open Anyway** |
| Linux (64-bit) | tar.gz | Unpack and run `pieceful` inside the folder |

The apps are not signed with a paid certificate, which is why the first start shows a warning.

## Run locally

```bash
git clone https://github.com/GianneAngely/pieceful.git
cd pieceful
npm run serve
```

Then open http://localhost:8087. You only need Node: there is nothing to install and no build step. Opening `index.html` straight from the folder does not work, because the game uses JavaScript modules. Add `?mute` to the address to keep it silent.

## Test and build

```bash
npm test
npm run zip
```

`npm test` runs the unit tests for the cut, the snapping, saving and where dropped pieces come to rest. `npm run zip` writes `itch/pieceful-web.zip`, the upload for itch.io, and stops if it is over 10 MB.

## Build the desktop apps

```bash
npm install
npm run app
```

The same game wrapped in Electron for macOS (Intel and Apple silicon), Windows and Linux, playable without internet (only Together needs it). `npm run app` builds all three on a Mac into `release/`; `app:mac`, `app:win` and `app:linux` build one. Raise `version` in `package.json` before a new release.

- The builds are not signed with a paid certificate, so macOS and Windows ask once before they open the app
- Saves stay in the app's own data folder and survive updates. They are separate from saves in the browser, and they depend on the app name and the `app://pieceful` address, so leave those as they are
- `node tools/appcheck.mjs` plays the packaged Mac app, muted and offline: the daily puzzle, quit and reopen, an update, your own photo, full screen. Add `--together` to try a shared table
- `node tools/appicon.mjs` makes the icon from the Cat barista picture

## Checks

The scripts in `tools/` play the game in a muted headless Chrome (macOS path) and save screenshots to `report/`, which stays out of git. Some useful ones:

- `node tools/solve.mjs`: solve a whole puzzle with real mouse or touch input
- `node tools/finalcheck.mjs desktop|phone|landscape|tablet`: the full player flow
- `node tools/textsweep.mjs`: every window in both languages and all text sizes
- `node tools/zipcheck.mjs <unzipped dir> 1280x800 report/zip`: the itch build inside a cross-origin frame, like on itch.io

## What's inside

- **index.html**: the page, its windows and styles
- **src/main.js**: the game: table, trays, dragging and snapping, saving, finish, time-lapse and menus
- **src/cut.js, board.js, box.js, rest.js**: the piece shapes, the groups and snapping, the wooden box, and where a dropped piece comes to rest
- **src/coop.js**: shared tables
- **src/audio.js**: sound effects, three tracks made in code and the player for the recorded ones
- **src/i18n.js, library.js, store.js**: Indonesian text, pictures and café wall, storage
- **packs/**: the sixteen pictures. To add a pack, put its pictures in a folder and list them in `packs.json`
- **assets/, lib/**: table art, font, music, Phaser and Trystero
- **test/, tools/**: unit tests, headless checks, art and music scripts
- **proto/**: the first Phaser and Pixi speed test
- **desktop/, electron-builder.yml**: the desktop window, the icons and the build settings
- **docs/**: the images in this README and the music licences. Design notes and the progress log (mostly in Indonesian) are in `docs/dev/`

## Credits

- Design and art direction: **Angel (Gianne Angely)**
- Pictures, frame and table art: made with Google Flow from Angel's direction
- Café, Rainy day and Night owl, and all sound effects: made in code for Pieceful
- [Chill lofi inspired](https://opengameart.org/content/chill-lofi-inspired) and [Lofi Hip Hop Loop](https://opengameart.org/content/lofi-hip-hop-loop) by omfgdude, and [Chill Out Theme](https://opengameart.org/content/chill-out-theme) by Komiku: CC0, details in [docs/music-licenses.md](docs/music-licenses.md)
- [Phaser](https://phaser.io) (MIT), [Trystero](https://github.com/dmotz/trystero) (MIT) and the [Fredoka](https://fonts.google.com/specimen/Fredoka) font (SIL Open Font License)

## Built with

Phaser 3 · JavaScript · Web Audio · WebRTC · Node

Plain JavaScript modules, no build step and no dependencies to install. Only the desktop apps need `npm install` (Electron and electron-builder).
