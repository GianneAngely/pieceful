// All sound is synthesized with Web Audio: no files, no licences.
// SFX: pick-up scuff, cardboard click when pieces join (pitch varies a little), tray tock, UI tick, chimes for big joins,
// milestones and a finished border, and a short finish jingle.
// Music: original synthesized tracks (Café, Rainy day, Night owl), CC0 lo-fi recordings played as seamless loops
// (tools/make_music.py; licenses in docs/music-licenses.md), or Off.
// Every voice takes (ctx, out, t) so the same code plays live and renders offline (renderPreview).

// ?mute (used by every test tool): the game runs its audio graph but nothing reaches the speakers
const MUTED = new URLSearchParams(location.search).has("mute");
export const TRACKS = {   // chords are MIDI notes; drums 0..1; mel = chance of a melody note per beat
  cafe: { title: "Café", bpm: 72, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], drums: 1, cut: 1600, mel: 0.45, bed: "vinyl" },
  rain: { title: "Rainy day", bpm: 64, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 64]], drums: 0.55, cut: 1300, mel: 0.35, bed: "rain" },
  night: { title: "Night owl", bpm: 58, chords: [[50, 53, 57, 64], [46, 50, 53, 57], [43, 46, 50, 53], [45, 50, 52, 55]], drums: 0, cut: 1100, mel: 0.55, bed: "vinyl", box: true },
  // CC0 recordings: `loop` = exact loop length in seconds from tools/make_music.py (anything after it is encoder padding)
  chill: { title: "Chill lofi", file: "assets/music/chill-lofi-inspired.m4a", loop: 66.8455,
    credit: { title: "Chill lofi inspired", artist: "omfgdude (OMF-Games)", url: "https://opengameart.org/content/chill-lofi-inspired" } },
  loop: { title: "Lofi loop", file: "assets/music/lofi-loop.m4a", loop: 68.0278,
    credit: { title: "Lofi Hip Hop Loop", artist: "omfgdude (OMF-Games)", url: "https://opengameart.org/content/lofi-hip-hop-loop" } },
  chillout: { title: "Chill out", file: "assets/music/chill-out-theme.m4a", loop: 65.9866,
    credit: { title: "Chill Out Theme", artist: "Komiku", url: "https://opengameart.org/content/chill-out-theme" } },
};
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const noiseBufs = new WeakMap();

function noise(ctx) {
  if (!noiseBufs.has(ctx)) {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBufs.set(ctx, b);
  }
  return noiseBufs.get(ctx);
}
function env(ctx, out, t, peak, attack, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}
function tone(ctx, out, t, freq, { type = "sine", peak = 0.2, attack = 0.005, decay = 0.3, detune = 0 } = {}) {
  const o = ctx.createOscillator();
  o.type = type; o.frequency.value = freq; o.detune.value = detune;
  o.connect(env(ctx, out, t, peak, attack, decay));
  o.start(t); o.stop(t + attack + decay + 0.05);
  return o;
}
function hiss(ctx, out, t, { type = "bandpass", freq = 2000, q = 1, peak = 0.2, attack = 0.002, decay = 0.05 } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noise(ctx); f.type = type; f.frequency.value = freq; f.Q.value = q;
  s.connect(f).connect(env(ctx, out, t, peak, attack, decay));
  s.start(t, Math.random() * 1.5); s.stop(t + attack + decay + 0.05);
}

export const voices = {
  pick(ctx, out, t) {   // a card lifted off the table: tiny paper scuff
    const k = 1 + (Math.random() - 0.5) * 0.2;
    hiss(ctx, out, t, { freq: 3200 * k, q: 2, peak: 0.11, decay: 0.03 });
    tone(ctx, out, t, 420 * k, { peak: 0.05, attack: 0.001, decay: 0.03 });
  },
  click(ctx, out, t) {   // two cardboard pieces pressed together: a soft body knock, then a bright little snap
    const k = 1 + (Math.random() - 0.5) * 0.16;
    tone(ctx, out, t, 180 * k, { peak: 0.22, attack: 0.001, decay: 0.06 });
    tone(ctx, out, t + 0.012, 820 * k, { peak: 0.26, attack: 0.001, decay: 0.06 });
    tone(ctx, out, t + 0.012, 1530 * k, { peak: 0.1, attack: 0.001, decay: 0.035 });
    hiss(ctx, out, t + 0.01, { freq: 2600 * k, q: 3, peak: 0.24, decay: 0.03 });
  },
  tray(ctx, out, t) {   // a piece set down in a wooden tray: low hollow tock
    const k = 1 + (Math.random() - 0.5) * 0.12;
    tone(ctx, out, t, 330 * k, { peak: 0.2, attack: 0.001, decay: 0.09 });
    tone(ctx, out, t, 610 * k, { peak: 0.07, attack: 0.001, decay: 0.05 });
    hiss(ctx, out, t, { freq: 1200 * k, q: 2, peak: 0.12, decay: 0.04 });
  },
  ui(ctx, out, t) {   // buttons: a quiet paper tick
    tone(ctx, out, t, 1250, { peak: 0.045, attack: 0.001, decay: 0.03 });
    hiss(ctx, out, t, { freq: 4200, q: 3, peak: 0.05, decay: 0.015 });
  },
  chime(ctx, out, t) {
    [84, 88, 91].forEach((m, i) => {
      tone(ctx, out, t + i * 0.07, hz(m), { peak: 0.09, attack: 0.004, decay: 1.2 });
      tone(ctx, out, t + i * 0.07, hz(m) * 2.76, { peak: 0.025, attack: 0.002, decay: 0.5 });
    });
  },
  milestone(ctx, out, t) {   // 25 / 50 / 75 %: two warm bell notes
    [79, 84].forEach((m, i) => {
      tone(ctx, out, t + i * 0.12, hz(m), { type: "triangle", peak: 0.08, attack: 0.004, decay: 1 });
      tone(ctx, out, t + i * 0.12, hz(m) * 2.76, { peak: 0.02, attack: 0.002, decay: 0.4 });
    });
  },
  edges(ctx, out, t) {   // the whole border is in: a rising music-box run
    [72, 76, 79, 83, 84].forEach((m, i) => tone(ctx, out, t + i * 0.08, hz(m + 12), { type: "triangle", peak: 0.06, attack: 0.003, decay: 0.9 }));
  },
  finish(ctx, out, t) {   // a short café jingle (about 4 s): a little tune over warm chords, ending on a bell
    const mel = [[76, 0], [79, 0.22], [84, 0.44], [83, 0.66], [81, 0.88], [79, 1.1], [81, 1.32], [84, 1.54], [88, 1.98]];
    for (const [m, at] of mel) {
      tone(ctx, out, t + at, hz(m), { type: "triangle", peak: 0.085, attack: 0.006, decay: at > 1.9 ? 2.4 : 0.7 });
      tone(ctx, out, t + at, hz(m) * 2.76, { peak: 0.018, attack: 0.002, decay: 0.4 });
    }
    for (const [ch, at] of [[[60, 64, 67], 0], [[57, 60, 64], 0.88], [[53, 57, 60, 65], 1.32], [[60, 64, 67, 72], 1.98]])
      for (const m of ch) tone(ctx, out, t + at, hz(m), { type: "triangle", peak: 0.03, attack: 0.05, decay: at > 1.9 ? 3 : 1.2 });
    tone(ctx, out, t + 1.98, hz(36), { peak: 0.12, attack: 0.02, decay: 2 });
  },
};

// One bar of track T starting at t. `bar` picks the chord; `rnd` adds small melody variation.
function musicBar(ctx, out, t, bar, rnd, T) {
  const BEAT = 60 / T.bpm, BAR = BEAT * 4, chord = T.chords[bar % 4], swing = (i) => (i % 2 ? BEAT * 0.58 : 0) + Math.floor(i / 2) * BEAT;
  const keys = ctx.createBiquadFilter();
  keys.type = "lowpass"; keys.frequency.value = T.cut; keys.connect(out);
  for (const at of T.drums ? [0, BEAT * 1.58] : [0]) for (const m of chord) {   // soft keys on 1 (and the swung "and" of 2)
    tone(ctx, keys, t + at + Math.random() * 0.015, hz(m), { peak: 0.07, attack: 0.012, decay: T.drums ? 2.2 : BAR });
    tone(ctx, keys, t + at, hz(m), { type: "triangle", peak: 0.025, attack: 0.012, decay: 1.4, detune: 7 });
  }
  tone(ctx, out, t, hz(chord[0] - 24), { peak: 0.16, attack: 0.02, decay: BEAT * 1.6 });          // bass
  tone(ctx, out, t + BEAT * 2, hz(chord[0] - 24 + 7), { peak: 0.12, attack: 0.02, decay: BEAT * 1.4 });
  if (T.drums) {
    for (const at of [0, BEAT * 2.58]) {                                                          // kick
      const o = ctx.createOscillator(), g = env(ctx, out, t + at, 0.32 * T.drums, 0.003, 0.28);
      o.frequency.setValueAtTime(115, t + at); o.frequency.exponentialRampToValueAtTime(45, t + at + 0.12);
      o.connect(g); o.start(t + at); o.stop(t + at + 0.35);
    }
    for (const at of [BEAT, BEAT * 3]) hiss(ctx, out, t + at, { freq: 1800, q: 0.8, peak: 0.14 * T.drums, attack: 0.002, decay: 0.16 });   // soft snare
    for (let i = 0; i < 8; i++) hiss(ctx, out, t + swing(i), { type: "highpass", freq: 7000, peak: (i % 2 ? 0.012 : 0.02) * T.drums, decay: 0.03 });
  }
  for (let b = 0; b < 4; b++) if (rnd() < T.mel) {                                               // a few melody notes from the chord
    const m = chord[Math.floor(rnd() * 4)] + (T.box ? 24 : 12), at = t + b * BEAT + (rnd() < 0.5 ? 0 : BEAT * 0.5);
    if (T.box) { tone(ctx, out, at, hz(m), { type: "triangle", peak: 0.045, attack: 0.003, decay: 1.2 }); tone(ctx, out, at, hz(m) * 2.76, { peak: 0.012, attack: 0.002, decay: 0.4 }); }
    else tone(ctx, keys, at, hz(m), { peak: 0.06, attack: 0.01, decay: 0.9 });
  }
  if (T.bed === "vinyl") for (let k = 0; k < 6; k++) hiss(ctx, out, t + rnd() * BAR, { type: "highpass", freq: 3000, peak: 0.02 + rnd() * 0.03, decay: 0.004 });   // crackle
  else for (let k = 0; k < 10; k++) hiss(ctx, out, t + rnd() * BAR, { type: "bandpass", freq: 2500 + rnd() * 2500, q: 2, peak: 0.015 + rnd() * 0.02, decay: 0.012 });   // raindrops
}
function bed(ctx, out, kind) {   // quiet looping noise under the music: vinyl hiss, or a softer, brighter rain wash
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise(ctx); s.loop = true;
  f.type = "bandpass"; f.frequency.value = kind === "rain" ? 2200 : 1200; f.Q.value = kind === "rain" ? 0.3 : 0.4;
  g.gain.value = kind === "rain" ? 0.018 : 0.006;
  s.connect(f).connect(g).connect(out); s.start();
  return s;
}
function chain(ctx) {   // master: warm lowpass; separate music and sfx levels
  const master = ctx.createGain(), warm = ctx.createBiquadFilter(), music = ctx.createGain(), sfx = ctx.createGain(), musicVol = ctx.createGain();
  warm.type = "lowpass"; warm.frequency.value = 5200;
  music.connect(warm); warm.connect(musicVol); musicVol.connect(master); sfx.connect(master); master.connect(ctx.destination);
  master.gain.value = 0.9; music.gain.value = 0.8;
  return { master, warm, music, sfx, musicVol };
}
function seeded(seed) { let a = seed; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---- live player ----
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(`puzzledesk.${k}`); localStorage.setItem(`puzzledesk.${k}`, v); } catch {} };
const vol = (v) => (v == null || isNaN(Number(v)) ? 1 : Math.min(1, Math.max(0, Number(v))));
const savedTrack = pref("track") ?? (pref("music") === "0" ? "off" : "cafe");
export const audio = {
  ctx: null, track: TRACKS[savedTrack] || savedTrack === "off" ? savedTrack : "cafe", on: { sfx: pref("sfx") !== "0" }, stats: { bars: 0, sfx: 0 },
  vol: { music: vol(pref("musicVol")), sfx: vol(pref("sfxVol")) },   // 0..1 sliders, separate for music and effects
  // call from a user gesture (browsers keep audio locked until then)
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.bus = chain(this.ctx);
      if (MUTED) this.bus.master.gain.value = 0;
      this.bus.sfx.gain.value = this.on.sfx ? this.vol.sfx : 0;
      this.bus.musicVol.gain.value = this.vol.music;
      this.rnd = seeded(7);
      this.setTrack(this.track);
      setInterval(() => this.schedule(), 100);
    }
    if (this.ctx.state === "suspended" && !document.hidden) this.ctx.resume();
  },
  schedule() {
    const T = TRACKS[this.track];
    if (!this.ctx || this.ctx.state !== "running" || !T || T.file) return;
    if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.05;   // after a pause: no burst of late bars
    while (this.next < this.ctx.currentTime + 0.6) {
      musicBar(this.ctx, this.bus.music, this.next, this.bar, this.rnd, T); this.stats.bars++;
      this.bar++; this.next += (60 / T.bpm) * 4;
    }
  },
  // "cafe" | "rain" | "night" | "off"; fades the old one out, starts the new one on a fresh bar
  setTrack(name) {
    this.track = name; pref("track", name);
    if (!this.ctx) return;
    const old = this.bus.music, oldBed = this.bed, oldSrc = this.src, fresh = this.ctx.createGain();
    old.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
    setTimeout(() => { old.disconnect(); oldBed?.stop(); oldSrc?.stop(); }, 1500);
    fresh.gain.value = 0.8; fresh.connect(this.bus.warm);
    this.bus.music = fresh; this.src = null;
    const T = TRACKS[name];
    this.bed = T && !T.file ? bed(this.ctx, fresh, T.bed) : null;
    if (T?.file) this.playFile(name, fresh);
    this.bar = 0; this.next = this.ctx.currentTime + 0.4;
    this.t0 = this.next;   // the player's progress bar counts from here
  },
  // seconds into the current track and its length (a synth track's "song" is 32 bars; a recording, its loop)
  position() {
    const T = TRACKS[this.track];
    if (!T || !this.ctx) return null;
    const len = T.file ? T.loop : (60 / T.bpm) * 4 * 32, at = Math.max(0, this.ctx.currentTime - (this.t0 ?? this.ctx.currentTime));
    return { at: at % len, len };
  },
  // a recorded track: fetched and decoded the first time it is picked, then looped sample-exact
  async playFile(name, out) {
    const T = TRACKS[name];
    try {
      this.buffers ??= {};
      this.buffers[name] ??= await fetch(T.file).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b));
    } catch { return; }
    if (this.track !== name || this.bus.music !== out) return;   // picked something else meanwhile
    const src = this.ctx.createBufferSource(), buf = this.buffers[name];
    src.buffer = buf; src.loop = true; src.loopStart = 0; src.loopEnd = Math.min(T.loop, buf.duration);
    src.connect(out); src.start();
    this.src = src; this.stats.files = (this.stats.files ?? 0) + 1;
  },
  setSfx(on) {
    this.on.sfx = on; pref("sfx", on ? "1" : "0");
    if (this.ctx) this.bus.sfx.gain.setTargetAtTime(on ? this.vol.sfx : 0, this.ctx.currentTime, 0.15);
  },
  setVolume(kind, v) {
    this.vol[kind] = v; pref(kind === "music" ? "musicVol" : "sfxVol", String(v));
    if (!this.ctx) return;
    if (kind === "music") this.bus.musicVol.gain.setTargetAtTime(v, this.ctx.currentTime, 0.08);
    else this.bus.sfx.gain.setTargetAtTime(this.on.sfx ? v : 0, this.ctx.currentTime, 0.08);
  },
  play(name) {
    if (!this.ctx || !this.on.sfx || this.ctx.state !== "running") return;
    voices[name](this.ctx, this.bus.sfx, this.ctx.currentTime + 0.005);
    this.stats.sfx++;
  },
  pause(hidden) { if (!this.ctx) return; if (hidden) this.ctx.suspend(); else this.ctx.resume(); },
};

// ---- offline preview: N seconds of music with the SFX sprinkled in, as a WAV data URL ----
export async function renderPreview(seconds = 24, track = "cafe", sfx = true) {   // synthesized tracks only
  const rate = 44100, ctx = new OfflineAudioContext(2, rate * seconds, rate), bus = chain(ctx), rnd = seeded(7), T = TRACKS[track];
  bed(ctx, bus.music, T.bed);
  for (let bar = 0, t = 0.1; t < seconds; bar++, t += (60 / T.bpm) * 4) musicBar(ctx, bus.music, t, bar, rnd, T);
  if (sfx) for (const [name, t] of [["pick", 2], ["click", 2.6], ["pick", 4], ["click", 4.5], ["pick", 6], ["click", 6.4], ["chime", 6.5], ["finish", seconds - 6]]) voices[name](ctx, bus.sfx, t);
  const buf = await ctx.startRendering();
  const n = buf.length, data = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); data.setUint32(4, 36 + n * 4, true); w(8, "WAVEfmt "); data.setUint32(16, 16, true); data.setUint16(20, 1, true);
  data.setUint16(22, 2, true); data.setUint32(24, rate, true); data.setUint32(28, rate * 4, true); data.setUint16(32, 4, true);
  data.setUint16(34, 16, true); w(36, "data"); data.setUint32(40, n * 4, true);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    data.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    data.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  const bytes = new Uint8Array(data.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { wav: btoa(bin), peak };
}
