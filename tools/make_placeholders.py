"""Plain placeholder pictures for the pack system, until Angel picks the packs and art style.
python3 tools/make_placeholders.py   writes packs/test/*.jpg and packs/games/*.jpg (2048x1536)"""
import math
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W, H = 2048, 1536
ROOT = Path(__file__).resolve().parent.parent / "packs"
FONT = "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf"


def gradient(top, bottom):
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / (H - 1)
        d.line([(0, y), (W, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return im, d


def hill(d, y, amp, col, ph):
    pts = [(0, H)] + [(x, H * y + math.sin(x / W * 6.3 + ph) * amp * H) for x in range(0, W + 8, 8)] + [(W, H)]
    d.polygon(pts, fill=col)


def label(d, text, sub, col="#ffffff", y=0.5):
    f, g = ImageFont.truetype(FONT, 190), ImageFont.truetype(FONT, 70)
    d.text((W / 2, H * y), text, font=f, fill=col, anchor="mm", stroke_width=10, stroke_fill="#5a4636")
    d.text((W / 2, H * y + 170), sub, font=g, fill=col, anchor="mm", stroke_width=5, stroke_fill="#5a4636")


def hills():
    im, d = gradient((183, 167, 230), (255, 230, 199))
    d.ellipse([W * .7, H * .17, W * .7 + 340, H * .17 + 340], fill="#fff4b8")
    for cx, cy in [(.2, .2), (.45, .14)]:
        for dx, r in [(0, 90), (110, 110), (220, 80)]:
            d.ellipse([W * cx + dx - r, H * cy - r, W * cx + dx + r, H * cy + r], fill="#fffaf5")
    hill(d, .62, .05, "#a9d8c0", 0); hill(d, .72, .04, "#8cc7a8", 2); hill(d, .84, .03, "#6fb593", 4)
    d.rectangle([W * .2, H * .58, W * .34, H * .74], fill="#f2b5c4")
    d.polygon([(W * .18, H * .59), (W * .27, H * .46), (W * .36, H * .59)], fill="#c97b8e")
    d.rectangle([W * .255, H * .65, W * .285, H * .74], fill="#fff8ee")
    return im


def night():
    im, d = gradient((38, 44, 92), (128, 102, 170))
    d.ellipse([W * .66, H * .12, W * .66 + 300, H * .12 + 300], fill="#fff2b0")
    d.ellipse([W * .66 + 90, H * .12 - 20, W * .66 + 390, H * .12 + 280], fill=(52, 56, 104))
    rnd = random.Random(3)
    for k in range(90):
        x, y, r = rnd.random() * W, rnd.random() * H * .7, 4 + k % 4 * 3
        d.ellipse([x - r, y - r, x + r, y + r], fill="#fff6d0")
    hill(d, .78, .04, "#4b4f8f", 1); hill(d, .88, .03, "#3a3d75", 3)
    for cx, cy in [(.15, .55), (.5, .62)]:
        for dx, r in [(0, 80), (100, 100), (200, 70)]:
            d.ellipse([W * cx + dx - r, H * cy - r, W * cx + dx + r, H * cy + r], fill="#c9c3ea")
    return im


def stripes():
    im = Image.new("RGB", (W, H), "#fff8ee")
    d = ImageDraw.Draw(im)
    cols = ["#f6b7c8", "#ffe08a", "#a9d8c0", "#b9c8f0", "#d7b8ef", "#ffc9a3"]
    for k in range(-6, 20):
        d.polygon([(k * 180, 0), (k * 180 + 120, 0), (k * 180 + 120 - H * .6, H), (k * 180 - H * .6, H)], fill=cols[k % 6])
    rnd = random.Random(5)
    for k in range(40):
        x, y = rnd.random() * W, rnd.random() * H
        d.ellipse([x - 46, y - 46, x + 46, y + 46], fill="#ffffff", outline="#5a4636", width=8)
    return im


def game(name, bg, accent, draw):
    im, d = gradient(bg, tuple(min(255, c + 40) for c in bg))
    draw(d, accent)
    label(d, name, "placeholder art", y=0.8)
    return im


def cake(d, a):
    for k, (w, c) in enumerate([(900, "#f6b7c8"), (720, "#a9d8c0"), (540, "#d7b8ef"), (380, "#ffe08a")]):
        y = H * .62 - k * 190
        d.rounded_rectangle([W / 2 - w / 2, y - 180, W / 2 + w / 2, y], 60, fill=c, outline="#5a4636", width=12)


def claw(d, a):
    d.rounded_rectangle([W * .3, H * .08, W * .7, H * .66], 50, fill="#bfe6f5", outline="#5a4636", width=14)
    for k in range(6):
        x = W * .36 + k * 120
        d.ellipse([x - 70, H * .5, x + 70, H * .5 + 140], fill=["#f6b7c8", "#ffe08a", "#a9d8c0"][k % 3], outline="#5a4636", width=8)
    d.line([(W / 2, H * .08), (W / 2, H * .3)], fill="#5a4636", width=14)
    d.arc([W / 2 - 110, H * .28, W / 2 + 110, H * .42], 200, 340, fill="#5a4636", width=18)


def bat(d, a):
    cx, cy = W / 2, H * .38
    d.polygon([(cx - 600, cy - 120), (cx - 120, cy - 40), (cx - 120, cy + 120), (cx - 300, cy + 60), (cx - 450, cy + 120)], fill="#3b3550")
    d.polygon([(cx + 600, cy - 120), (cx + 120, cy - 40), (cx + 120, cy + 120), (cx + 300, cy + 60), (cx + 450, cy + 120)], fill="#3b3550")
    d.ellipse([cx - 170, cy - 170, cx + 170, cy + 200], fill="#3b3550")
    for s in (-1, 1):
        d.ellipse([cx + s * 70 - 30, cy - 40, cx + s * 70 + 30, cy + 20], fill="#fff6d0")


def owl(d, a):
    cx, cy = W / 2, H * .38
    d.ellipse([cx - 380, cy - 380, cx + 380, cy + 420], fill="#f3f3f7", outline="#5a4636", width=14)
    for s in (-1, 1):
        d.ellipse([cx + s * 170 - 140, cy - 140, cx + s * 170 + 140, cy + 140], fill="#ffffff", outline="#5a4636", width=12)
        d.ellipse([cx + s * 170 - 60, cy - 60, cx + s * 170 + 60, cy + 60], fill="#e7b33a")
    d.polygon([(cx - 40, cy + 120), (cx + 40, cy + 120), (cx, cy + 200)], fill="#e7b33a")


if __name__ == "__main__":
    out = {"test": {"hills": hills(), "night": night(), "stripes": stripes()},
           "games": {"cake-tower": game("Cake Tower", (248, 217, 211), "#c2476a", cake),
                     "claw-friends": game("Claw Friends", (214, 236, 240), "#4a8fb0", claw),
                     "scaredy-bat": game("Scaredy Bat", (196, 176, 226), "#3b3550", bat),
                     "owl-stare": game("Owl Stare", (52, 62, 110), "#e7b33a", owl)}}
    for pack, ims in out.items():
        (ROOT / pack).mkdir(parents=True, exist_ok=True)
        for name, im in ims.items():
            im.save(ROOT / pack / f"{name}.jpg", quality=86)
            print(pack, name)
