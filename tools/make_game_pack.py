"""Pack "From Angel's games": pictures made from each game's own art (Angel OK'd, 17 Oct).
python3 tools/make_game_pack.py   writes packs/games/<id>.webp (4:3) + <id>-thumb.webp
  cake-tower:   the shop background with a tower of real cake tier sprites stacked on the counter
  claw-friends: itch cover art
  owl-stare, scaredy-bat: Flow redraws (art/flow/2k-games, gitignored) from each game's own Flow concept art
Reads the sister projects in ~/Documents/Projects (never writes there).
"""
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
GAMES = ROOT.parent
OUT = ROOT / "packs/games"


def crop43(im, align=0.5):   # align: 0 = keep the left edge, 1 = keep the right edge
    w, h = im.size
    if w / h > 4 / 3:
        nw = round(h * 4 / 3); x = round((w - nw) * align); return im.crop((x, 0, x + nw, h))
    nh = round(w * 3 / 4); return im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))


def cake_tower():
    ct = GAMES / "CakeTower"
    bg = Image.open(ct / "assets/bg-landscape.jpg").convert("RGBA")
    anchors = json.loads((ct / "art/sprites/anchors.json").read_text())
    W, H = bg.size
    counter = int(H * 0.755)                 # counter top surface in the shop picture
    stand = Image.open(ct / "art/sprites/stand.png").convert("RGBA")
    s = 540 / stand.width
    stand = stand.resize((540, round(stand.height * s)), Image.LANCZOS)
    cx = W // 2
    bg.alpha_composite(stand, (cx - stand.width // 2, counter - stand.height))
    rim = counter - stand.height + anchors["stand"]["top"] * stand.height   # where the first cake sits
    width = 440
    for name in ["pink", "mint", "lavender", "yellow", "peach", "vanilla"]:
        t = Image.open(ct / f"art/sprites/tier-{name}.png").convert("RGBA")
        t = t.resize((width, round(t.height * width / t.width)), Image.LANCZOS)
        a = anchors[f"tier-{name}"]
        y = round(rim - a["bottom"] * t.height)
        bg.alpha_composite(t, (cx - width // 2, y))
        rim = y + a["top"] * t.height
        width = round(width * 0.88)
    # 4:3 around the tower
    nw = round(H * 4 / 3)
    return bg.crop((cx - nw // 2, 0, cx + nw // 2, H)).convert("RGB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    pics = {
        "cake-tower": cake_tower(),
        "claw-friends": crop43(Image.open(GAMES / "ClawFriends/itch/cover-raw.png").convert("RGB")),
        "owl-stare": crop43(Image.open(next((ROOT / "art/flow/2k-games").glob("Owls_sitting*.jpg"))).convert("RGB"), align=0.85),   # keep the crowned boss owl
        "scaredy-bat": crop43(Image.open(next((ROOT / "art/flow/2k-games").glob("Bat_flying*.jpg"))).convert("RGB")),
    }
    for pid, im in pics.items():
        if im.width > 2048: im = im.resize((2048, 1536), Image.LANCZOS)
        im.save(OUT / f"{pid}.webp", quality=84, method=6)
        im.resize((360, 270), Image.LANCZOS).save(OUT / f"{pid}-thumb.webp", quality=80, method=6)
        print(f"packs/games/{pid}.webp {im.size} {(OUT / f'{pid}.webp').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
