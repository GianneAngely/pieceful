// Play together: free peer-to-peer co-op over WebRTC (trystero, signalling over public Nostr relays).
// No accounts, no servers of our own, nothing to pay for. A table has a short code; a public table is also
// announced in a shared lobby so anyone can find it. Every player keeps a full copy of the puzzle, so when
// the host leaves the others just carry on.
const APP = { appId: "pieceful-cafe-v1" };
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const COLORS = ["#e0607e", "#5b9bd5", "#5fb27a", "#e39b3b", "#9b6fd0", "#3fb0b0", "#d4644a", "#8a8f3a"];
const NAMES = ["Latte", "Mocha", "Matcha", "Biscuit", "Muffin", "Honey", "Cocoa", "Peach", "Mochi", "Toffee", "Maple", "Berry"];
const EMOTES = ["👋", "🎉", "❤️", "👀", "🙌", "☕"];
import { t } from "./i18n.js";
const f = (s, o) => t(s).replace(/\{(\w+)\}/g, (_, k) => o[k]);   // translated text with {placeholders}
const $ = (id) => document.getElementById(id);
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(`puzzledesk.${k}`); localStorage.setItem(`puzzledesk.${k}`, v); } catch {} };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const code5 = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (v) => CODE_CHARS[v % CODE_CHARS.length]).join("");
let lib = null;   // trystero, loaded the first time someone opens Play together

export const coop = {
  room: null, code: null, isPublic: false, peers: new Map(), me: null, api: null, lobby: null, ads: new Map(), placedByMe: 0,
  _drag: 0, _cur: 0, _lastCur: null,

  init(api) {
    this.api = api;
    this.me = { name: pref("coopName") || `${NAMES[Math.floor(Math.random() * NAMES.length)]} ${Math.floor(10 + Math.random() * 90)}`,
      color: pref("coopColor") || COLORS[Math.floor(Math.random() * COLORS.length)] };
    this.buildUI();
    const want = new URLSearchParams(location.search).get("room");
    if (want) setTimeout(() => this.join(want), 300);
  },
  async load() { lib ??= await import("../lib/trystero-nostr.js"); return lib; },

  // ---- rooms ----
  async create(isPublic) {
    await this.leave();
    this.code = code5(); this.isPublic = isPublic;
    await this.enter();
    this.toast(isPublic ? t("Your public table is open. Anyone in the lobby can join.") : f("Your table is ready. Share the code {code}.", { code: this.code }));
    if (isPublic) this.startAds();
    this.render();
  },
  async join(code) {
    code = String(code).trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) { this.toast(t("That code looks too short.")); return; }
    await this.leave();
    this.code = code; this.isPublic = false; this.wantState = true;
    await this.enter();
    this.toast(f("Joining table {code}…", { code }));
    this.render();
    clearTimeout(this.lonely);
    this.lonely = setTimeout(() => { if (this.room && !this.peers.size) this.toast(t("Nobody is at this table yet. They will see your puzzle when they join.")); }, 15000);
  },
  async enter() {
    const { joinRoom } = await this.load();
    const room = (this.room = joinRoom(APP, `table-${this.code}`));
    // trystero 0.26 actions: action.send(data, { target }), action.onMessage = (data, { peerId }) => …
    const act = (name, fn) => {
      const a = room.makeAction(name);
      a.onMessage = (d, meta) => { if (this.room === room) fn(d, meta?.peerId ?? meta); };
      return (data, peer) => a.send(data, peer ? { target: peer } : undefined);
    };
    this.tx = {
      hello: act("hello", (d, peer) => this.hello(d, peer)),
      need: act("need", (_d, peer) => this.sendState(peer)),
      state: act("state", (d) => this.gotState(d)),
      drag: act("drag", (d) => this.api.desk()?.remoteMove(d.i, d.x, d.y)),
      drop: act("drop", (d) => this.api.desk()?.remoteDrop(d.i, d.x, d.y, d.tol, d.rest)),
      place: act("place", (d) => this.api.desk()?.remotePlace(d.list)),
      turn: act("turn", (d) => this.api.desk()?.remoteTurn(d.i, d.r)),
      cur: act("cur", (d, peer) => { const p = this.peers.get(peer); if (p) { p.x = d.x; p.y = d.y; p.seen = performance.now(); } }),
      emote: act("emote", (d, peer) => this.showEmote(peer, d.e)),
      placed: act("placed", (d, peer) => { const p = this.peers.get(peer); if (p) { p.placed = d.n; this.render(); } }),
    };
    room.onPeerJoin = (peer) => this.tx.hello({ ...this.me, placed: this.placedByMe }, peer);
    room.onPeerLeave = (peer) => { const p = this.peers.get(peer); this.peers.delete(peer); p?.el?.remove(); if (p) this.toast(f("{name} left the table.", { name: p.name })); this.render(); };
    history.replaceState(null, "", `${location.pathname}?room=${this.code}${location.search.includes("mute") ? "&mute" : ""}`);
    document.body.classList.add("in-room");
  },
  async leave() {
    clearInterval(this.adTimer); clearTimeout(this.lonely);
    if (this.room) { try { await this.room.leave(); } catch {} }
    for (const p of this.peers.values()) p.el?.remove();
    this.room = null; this.peers.clear(); this.code = null; this.wantState = false;
    if (this.lobby && !this.lobbyOpen) { try { await this.lobby.leave(); } catch {} this.lobby = null; }
    document.body.classList.remove("in-room");
    if (/[?&]room=/.test(location.search)) history.replaceState(null, "", location.pathname + (location.search.includes("mute") ? "?mute" : ""));
    this.render();
  },
  hello(d, peer) {
    const known = this.peers.has(peer);
    this.peers.set(peer, { ...(this.peers.get(peer) ?? {}), name: String(d.name).slice(0, 24), color: COLORS.includes(d.color) ? d.color : COLORS[0], placed: d.placed | 0 });
    // two players with the same cursor colour: the one with the larger id takes a free colour
    if (d.color === this.me.color && lib?.selfId > peer) {
      const used = new Set([...this.peers.values()].map((p) => p.color));
      this.me.color = COLORS.find((c) => !used.has(c)) ?? this.me.color;
      this.tx.hello({ ...this.me, placed: this.placedByMe });
    }
    if (!known) {
      this.toast(f("{name} joined the table.", { name: this.peers.get(peer).name }));
      if (this.wantState) { this.wantState = false; this.tx.need({}, peer); }
    }
    this.render();
  },

  // ---- the puzzle travels with the table: a newcomer gets the whole state from anyone already there ----
  sendState(peer) {
    const s = this.api.desk();
    if (!s) return;
    const snap = s.snapshot(), item = s.item;
    // packs are in every copy of the game; a photo (or a picture from another player) travels as a JPEG
    const picture = item.ref.startsWith("pack/") ? null : s.puz.img.toDataURL("image/jpeg", 0.85);
    this.tx.state({ snap, ref: item.ref, title: item.title, game: item.game ?? null, picture }, peer);
  },
  gotState(d) { this.api.load(d); },
  puzzleChanged() { if (this.room) for (const peer of this.peers.keys()) this.sendState(peer); },

  // ---- outgoing moves ----
  send(type, data) { if (this.room && this.peers.size) this.tx[type]?.(data); },
  dragging(i, x, y) {
    const now = performance.now();
    if (!this.room || !this.peers.size || now - this._drag < 45) return;
    this._drag = now; this.tx.drag({ i, x, y });
  },
  cursor(x, y) {
    const now = performance.now();
    if (!this.room || !this.peers.size || now - this._cur < 70) return;
    this._cur = now; this.tx.cur({ x: Math.round(x), y: Math.round(y) });
  },
  placed(n) { this.placedByMe += n; if (this.room) { this.tx.placed({ n: this.placedByMe }); this.render(); } },

  // ---- other players' cursors, drawn over the table every frame ----
  frame(scene) {
    if (!this.room) return;
    const now = performance.now(), dpr = scene.game.config.zoom ? 1 / scene.game.config.zoom : 1;
    for (const p of this.peers.values()) {
      if (p.x === undefined) continue;
      if (!p.el) {
        p.el = document.createElement("div"); p.el.className = "cursor";
        p.el.innerHTML = `<svg viewBox="0 0 24 24"><path d="M4 3l15 7.5-6.2 1.7L9.5 19z"/></svg><span></span>`;
        document.body.append(p.el);
      }
      p.el.style.setProperty("--c", p.color);
      p.el.querySelector("span").textContent = p.name;
      const q = scene.toScreen(p.x, p.y);
      p.el.style.transform = `translate(${q.x / dpr}px, ${q.y / dpr}px)`;
      p.el.style.opacity = now - (p.seen ?? 0) > 8000 ? 0.35 : 1;
    }
  },
  showEmote(peer, e) {
    if (!EMOTES.includes(e)) return;
    const p = peer ? this.peers.get(peer) : null, b = document.createElement("div");
    b.className = "emote"; b.textContent = e;
    const anchor = p?.el ?? $("coopBar");
    const r = anchor.getBoundingClientRect();
    b.style.left = `${Math.min(innerWidth - 50, r.left + (p ? 10 : r.width / 2))}px`; b.style.top = `${Math.max(10, r.top - (p ? 34 : 50))}px`;
    document.body.append(b);
    setTimeout(() => b.remove(), 1800);
  },

  // ---- public lobby: hosts of public tables announce them; anyone browsing sees the list ----
  async openLobby(on) {
    this.lobbyOpen = on;
    if (on && !this.lobby) {
      const { joinRoom } = await this.load();
      const lobby = (this.lobby = joinRoom(APP, "lobby"));
      const ad = lobby.makeAction("ad");
      this.sendAd = (data, peer) => ad.send(data, peer ? { target: peer } : undefined);
      ad.onMessage = (a, meta) => { const peer = meta?.peerId ?? meta; this.ads.set(peer, { ...a, seen: Date.now() }); this.renderLobby(); };
      lobby.onPeerJoin = (peer) => { if (this.isPublic && this.room) this.sendAd(this.ad(), peer); };
      lobby.onPeerLeave = (peer) => { this.ads.delete(peer); this.renderLobby(); };
      clearInterval(this.lobbyTimer);
      this.lobbyTimer = setInterval(() => this.renderLobby(), 3000);
    }
    if (!on && this.lobby && !(this.isPublic && this.room)) { try { await this.lobby.leave(); } catch {} this.lobby = null; clearInterval(this.lobbyTimer); }
    this.renderLobby();
  },
  ad() {
    const s = this.api.desk();
    return { code: this.code, title: s?.item.title ?? "Puzzle", pieces: s?.puz.pieces.length ?? 0, players: this.peers.size + 1, host: this.me.name };
  },
  async startAds() {
    await this.openLobby(true);
    clearInterval(this.adTimer);
    const tick = () => { if (this.isPublic && this.room && this.sendAd) this.sendAd(this.ad()); };
    tick(); this.adTimer = setInterval(tick, 4000);
  },
  renderLobby() {
    const box = $("lobbyList");
    if (!box) return;
    const now = Date.now(), list = [...this.ads.values()].filter((a) => now - a.seen < 13000 && a.code !== this.code);
    box.replaceChildren();
    if (!this.lobby) { box.innerHTML = `<p class="hint">${t("Open the list to look for public tables.")}</p>`; return; }
    if (!list.length) { box.innerHTML = `<p class="hint">${t("No public tables right now. Start one and friends can find it here.")}</p>`; return; }
    for (const a of list) {
      const row = document.createElement("div"); row.className = "lobby-row";
      row.innerHTML = `<span><b>${esc(a.title)}</b><small>${a.pieces | 0} ${t("pieces")} · ${a.players | 0} ${t("at the table")} · ${t("by")} ${esc(a.host)}</small></span>`;
      const go = document.createElement("button"); go.className = "pill go"; go.textContent = t("Join");
      go.onclick = () => { $("together").hidden = true; this.join(a.code); };
      row.append(go); box.append(row);
    }
  },

  // ---- UI ----
  open() { $("together").hidden = false; this.render(); this.openLobby(true); },
  buildUI() {
    $("coopName").value = this.me.name;
    $("coopName").oninput = () => { this.me.name = $("coopName").value.slice(0, 24) || "Guest"; pref("coopName", this.me.name); if (this.room) this.tx.hello({ ...this.me, placed: this.placedByMe }); this.render(); };
    $("coopColors").replaceChildren(...COLORS.map((c) => {
      const b = document.createElement("button"); b.className = "swatch"; b.style.background = c; b.setAttribute("aria-label", "Cursor colour");
      b.onclick = () => { this.me.color = c; pref("coopColor", c); if (this.room) this.tx.hello({ ...this.me, placed: this.placedByMe }); this.render(); };
      return b;
    }));
    $("coopPrivate").onclick = () => this.create(false);
    $("coopPublic").onclick = () => this.create(true);
    $("coopJoin").onclick = () => this.join($("coopCode").value);
    $("coopCode").onkeydown = (e) => { if (e.key === "Enter") this.join($("coopCode").value); };
    $("coopLeave").onclick = () => { this.leave(); this.toast(t("You left the table. Your puzzle stays here.")); };
    $("coopCopy").onclick = async () => {
      const link = `${location.origin}${location.pathname}?room=${this.code}`;
      try { await navigator.clipboard.writeText(link); this.toast(t("Invite link copied.")); } catch { prompt("Copy this invite link", link); }
    };
    $("togetherClose").onclick = () => { $("together").hidden = true; this.openLobby(false); };
    $("coopBarOpen").onclick = () => this.open();
    $("emotes").replaceChildren(...EMOTES.map((e) => {
      const b = document.createElement("button"); b.textContent = e; b.setAttribute("aria-label", `Send ${e}`);
      b.onclick = () => { this.send("emote", { e }); this.showEmote(null, e); };
      return b;
    }));
    this.render();
  },
  render() {
    const inRoom = !!this.room;
    $("coopOut").hidden = inRoom; $("coopIn").hidden = !inRoom; $("coopBar").hidden = !inRoom;
    for (const b of $("coopColors").children) b.classList.toggle("on", b.style.background === this.colorCss(this.me.color));
    if (!inRoom) return;
    $("coopCodeBig").textContent = this.code;
    $("coopKind").textContent = t(this.isPublic ? "Public table · listed in the lobby" : "Private table · only people with the code");
    const chip = (p, me) => `<li style="--c:${p.color}"><i></i>${esc(p.name)}${me ? ` (${t("you")})` : ""}<small>${p.placed | 0} ${t("placed")}</small></li>`;
    const all = [chip({ ...this.me, placed: this.placedByMe }, true), ...[...this.peers.values()].map((p) => chip(p, false))].join("");
    $("coopPlayers").innerHTML = all;
    $("coopBarCode").textContent = this.code;
    $("coopBarDots").innerHTML = [this.me, ...this.peers.values()].map((p) => `<i style="--c:${p.color}" title="${esc(p.name)}"></i>`).join("");
  },
  colorCss(hex) { const v = parseInt(hex.slice(1), 16); return `rgb(${v >> 16}, ${(v >> 8) & 255}, ${v & 255})`; },
  toast(msg) {
    const t = $("toast"); t.textContent = msg; t.hidden = false; t.classList.remove("quiet"); t.style.left = t.style.top = t.style.bottom = "";
    clearTimeout(this.toastT); this.toastT = setTimeout(() => (t.hidden = true), 3200);
  },
};

// for the finish card: who placed how many pieces at this table
coop.tally = function () {
  if (!this.room) return null;
  return [{ name: `${this.me.name} (${t("you")})`, placed: this.placedByMe }, ...[...this.peers.values()].map((p) => ({ name: p.name, placed: p.placed | 0 }))].sort((a, b) => b.placed - a.placed);
};
