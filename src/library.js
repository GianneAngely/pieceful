// Pictures and finished puzzles: packs from packs/packs.json, the player's own photos and the gallery.
// Photos stay in this browser (IndexedDB); nothing here sends data anywhere.
import * as store from "./store.js";

const MAX_PHOTOS = 6;
let packs;

export async function loadPacks() {
  packs ??= fetch("packs/packs.json").then((r) => r.json()).then((d) => d.packs).catch(() => []);
  return packs;
}

// "pack/<packId>/<imageId>" | "photo/<id>" -> { ref, title, game, url? , blob? }
export async function find(ref) {
  const [kind, a, b] = ref.split("/");
  if (kind === "photo") {
    const blob = await store.get(`photo:${a}`);
    return blob && { ref, title: "Your photo", blob };
  }
  const img = (await loadPacks()).find((p) => p.id === a)?.images.find((i) => i.id === b);
  return img && { ref, title: img.title, game: img.game ?? null, url: `packs/${img.src}` };
}

// The picture as a canvas, long side at most `long` px, aspect clamped to 1:2..2:1 (centre crop).
// `crop` (optional, 0..1 of the picture): the part the player picked in Preview & crop.
export async function picture(item, long, crop) {
  const bmp = item.blob ? await createImageBitmap(item.blob, { imageOrientation: "from-image" })
    : await new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = item.url; });
  let sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
  if (crop) { sx = crop.x * bmp.width; sy = crop.y * bmp.height; sw = crop.w * bmp.width; sh = crop.h * bmp.height; }
  if (sw > sh * 2) { sx += (sw - sh * 2) / 2; sw = sh * 2; }
  if (sh > sw * 2) { sy += (sh - sw * 2) / 2; sh = sw * 2; }
  const k = long / Math.max(sw, sh);
  const c = document.createElement("canvas");
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext("2d");
  g.fillStyle = "#fffaf3"; g.fillRect(0, 0, c.width, c.height);   // a see-through PNG gets a cream paper backing, not invisible pieces
  g.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}

export async function photos() { return (await store.get("photos")) ?? []; }

// Keep a chosen file as a photo; only the newest MAX_PHOTOS are kept. Returns its ref.
export async function addPhoto(file) {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await store.put(`photo:${id}`, file);
  const list = [id, ...(await photos())];
  for (const old of list.slice(MAX_PHOTOS)) await store.del(`photo:${old}`);
  await store.put("photos", list.slice(0, MAX_PHOTOS));
  return `photo/${id}`;
}

export async function gallery() { return (await store.get("gallery")) ?? []; }

export async function addToGallery(entry) {
  const list = [entry, ...(await gallery())];
  await store.put("gallery", list);
  return list;
}

export const thumb = (canvas, w = 360) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = Math.round(w * canvas.height / canvas.width);
  c.getContext("2d").drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.82);
};
