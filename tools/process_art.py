"""Flow renders (art/flow, gitignored) -> web assets.

python3 tools/process_art.py
  art/flow/2k/*.jpg   16 pack pictures, 2752x1536 -> centre crop 4:3 -> packs/<pack>/<id>.webp 2048x1536 + 360px thumb
  art/flow/1k/*.jpg   desk/UI sprites on #00FF00 -> keyed, trimmed -> assets/art/*.webp
  art/flow/01-desk-wood.jpg -> assets/art/desk-wood.jpg 1024x1024
Green keying is Cake Tower's tools/process_assets.py key_green (border flood fill + enclosed pockets + despill).
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
FLOW = ROOT / "art/flow"
ART = ROOT / "assets/art"

PACKS = {   # file name prefix in art/flow/2k -> (pack, id, title)
    "Pastel_caf": ("cafe", "storefront", "Pastel café"),
    "Café_counter": ("cafe", "counter", "Cake counter"),
    "Cat_barista": ("cafe", "barista", "Cat barista"),
    "Café_table": ("cafe", "rainy-window", "Rainy window"),
    "Bakery_shelf": ("cafe", "bakery-shelf", "Bakery shelf"),
    "Cat_sleeping_on_caf": ("cafe", "terrace", "Café terrace"),
    "Breakfast_table": ("cafe", "pancakes", "Pancake breakfast"),
    "Dog_sleeping": ("cafe", "night-cafe", "Night café"),
    "Cat_watching_birds": ("desk", "study-desk", "Sunny study desk"),
    "Craft_desk": ("desk", "craft-desk", "Craft desk"),
    "Cat_sleeping_on_books": ("desk", "book-cat", "Book stack cat"),
    "Sewing_corner": ("desk", "sewing", "Sewing corner"),
    "Painting_corner": ("desk", "painting", "Painting corner"),
    "Bedroom_desk": ("desk", "night-desk", "Desk at night"),
    "Hamster_sleeping": ("desk", "bookshelf", "Trinket shelf"),
    "Assembling_jigsaw": ("desk", "puzzle-desk", "Puzzle on the desk"),
}
SPRITES = {   # art/flow/1k prefix -> (name, longest side px)
    "Wooden_tray": ("tray", 900), "Blank_cream_sheet": ("paper", 900), "Wooden_picture_frame": ("frame", 900),
    "Pink_mug": ("mug", 420), "Succulent": ("plant", 420), "Three_pastel_colored_pencils": ("pencils", 460),
    "Yellow_sticky_notes": ("sticky", 380), "Ginger_cat": ("cat", 560), "Strawberry_layer_cake": ("cake", 380),
}


def key_green(path):
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(np.int16)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    greenness = g - np.maximum(r, b)
    strong = Image.fromarray(((greenness > 35) * 255).astype(np.uint8)).copy()
    h, w = greenness.shape
    for seed in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        if strong.getpixel(seed) == 255:
            ImageDraw.floodfill(strong, seed, 128)
    bg = (np.array(strong) == 128) | ((g > 160) & (greenness > 90))
    band = np.asarray(Image.fromarray((bg * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
    band &= ~bg
    alpha = np.ones((h, w), np.float32)
    alpha[bg] = 0
    alpha[band] = np.clip(1 - (greenness[band] - 8) / 50.0, 0, 1)
    out = rgb.copy()
    out[..., 1] = np.where(band | bg, np.minimum(g, np.maximum(r, b) + 4), g)
    img = Image.fromarray(np.dstack([out.clip(0, 255).astype(np.uint8), (alpha * 255).astype(np.uint8)]), "RGBA")
    return img.crop(img.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())


def fit(img, side):
    k = side / max(img.size)
    return img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)


def find(folder, prefix):
    hits = sorted(p for p in (FLOW / folder).glob("*.jpg") if p.name.startswith(prefix))
    assert len(hits) == 1, (prefix, [h.name for h in hits])
    return hits[0]


def main():
    ART.mkdir(parents=True, exist_ok=True)
    for prefix, (pack, pid, _title) in PACKS.items():
        im = Image.open(find("2k", prefix)).convert("RGB")
        w = round(im.height * 4 / 3)
        im = im.crop(((im.width - w) // 2, 0, (im.width - w) // 2 + w, im.height)).resize((2048, 1536), Image.LANCZOS)
        out = ROOT / "packs" / pack
        out.mkdir(parents=True, exist_ok=True)
        im.save(out / f"{pid}.webp", quality=82, method=6)
        im.resize((360, 270), Image.LANCZOS).save(out / f"{pid}-thumb.webp", quality=80, method=6)
        print(f"packs/{pack}/{pid}.webp {(out / f'{pid}.webp').stat().st_size // 1024} KB")
    for prefix, (name, side) in SPRITES.items():
        sprite = fit(key_green(find("1k", prefix)), side)
        sprite.save(ART / f"{name}.webp", quality=90, method=6)
        print(f"assets/art/{name}.webp {sprite.size} {(ART / f'{name}.webp').stat().st_size // 1024} KB")
    # four washi strips in one render -> one sprite each (split at the green gaps between them)
    strips = key_green(find("1k", "Four_washi"))
    cols = np.asarray(strips.getchannel("A")).max(axis=0) > 20
    edges = np.flatnonzero(np.diff(np.r_[0, cols.astype(int), 0]))
    for k, (x0, x1) in enumerate(zip(edges[::2], edges[1::2])):
        s = strips.crop((x0, 0, x1, strips.height))
        s = s.crop(s.getchannel("A").getbbox())
        s = fit(s, 260)
        s.save(ART / f"washi-{k}.webp", quality=90, method=6)
        print(f"assets/art/washi-{k}.webp {s.size}")
    wood = Image.open(FLOW / "01-desk-wood.jpg").convert("RGB").resize((1024, 1024), Image.LANCZOS)
    wood.save(ART / "desk-wood.jpg", quality=85)
    print(f"assets/art/desk-wood.jpg {(ART / 'desk-wood.jpg').stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
