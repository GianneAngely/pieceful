# report/layout/options.jpg: A / B / C, desktop + phone side by side for each
import os
from PIL import Image, ImageDraw, ImageFont
D = "report/layout/"
names = {"a": "A  Café rail: latte cup fills up", "b": "B  Recipe card: the picture fills with colour", "c": "C  Shop sign + menu board"}
try:
    f = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 34)
except Exception:
    f = ImageFont.load_default()
rows = []
for k, title in names.items():
    d = Image.open(D + f"{k}-desktop.png" if os.path.exists(D + f"{k}-desktop.png") else D + f"{k}-desktop.jpg").convert("RGB"); p = Image.open(D + f"{k}-phone.png" if os.path.exists(D + f"{k}-phone.png") else D + f"{k}-phone.jpg").convert("RGB")
    h = 820
    d = d.resize((round(d.width * h / d.height), h)); p = p.resize((round(p.width * h / p.height), h))
    r = Image.new("RGB", (d.width + p.width + 30, h + 60), "white")
    ImageDraw.Draw(r).text((8, 12), title, fill=(122, 74, 46), font=f)
    r.paste(d, (0, 60)); r.paste(p, (d.width + 30, 60))
    rows.append(r)
W = max(r.width for r in rows)
sheet = Image.new("RGB", (W, sum(r.height for r in rows) + 40 * len(rows)), "white")
y = 0
for r in rows: sheet.paste(r, (0, y)); y += r.height + 40
sheet.save(D + "options.jpg", quality=84)
print("sheet", sheet.size)
