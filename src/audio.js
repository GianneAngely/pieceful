// All sound is synthesized with Web Audio: no files, no licences.
// SFX: pick-up tick, wooden click when pieces join, chime for a big join, finish arpeggio.
// Music: an original lo-fi loop (Fmaj7 - Em7 - Dm7 - Cmaj7, 72 BPM, swung hats, soft keys, vinyl crackle).
// Every voice takes (ctx, out, t) so the same code plays live and renders offline (renderPreview).

// ?mute (used by every test tool): the game runs its audio graph but nothing reaches the speakers
const MUTED = new URLSearchParams(location.search).has("mute");
const BPM = 72, BEAT = 60 / BPM, BAR = BEAT * 4;
const CHORDS = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];   // MIDI notes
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
  pick(ctx, out, t) { hiss(ctx, out, t, { freq: 3200, q: 2, peak: 0.12, decay: 0.03 }); },
  click(ctx, out, t) {   // wooden knock: short body resonance + bright tap
    const k = 1 + (Math.random() - 0.5) * 0.1;
    tone(ctx, out, t, 820 * k, { peak: 0.32, attack: 0.001, decay: 0.07 });
    tone(ctx, out, t, 1530 * k, { peak: 0.12, attack: 0.001, decay: 0.04 });
    hiss(ctx, out, t, { freq: 2400 * k, q: 3, peak: 0.25, decay: 0.035 });
  },
  chime(ctx, out, t) {
    [84, 88, 91].forEach((m, i) => {
      tone(ctx, out, t + i * 0.07, hz(m), { peak: 0.09, attack: 0.004, decay: 1.2 });
      tone(ctx, out, t + i * 0.07, hz(m) * 2.76, { peak: 0.025, attack: 0.002, decay: 0.5 });
    });
  },
  finish(ctx, out, t) {
    [72, 76, 79, 84, 88, 91, 96].forEach((m, i) => {
      tone(ctx, out, t + i * 0.11, hz(m), { type: "triangle", peak: 0.08, attack: 0.006, decay: 1.6 });
      tone(ctx, out, t + i * 0.11, hz(m) * 2.76, { peak: 0.02, attack: 0.002, decay: 0.6 });
    });
    for (const m of [60, 64, 67, 71]) tone(ctx, out, t, hz(m), { type: "triangle", peak: 0.035, attack: 0.4, decay: 3 });
  },
};

// One bar of music starting at t. `bar` picks the chord; `rnd` adds small melody variation.
function musicBar(ctx, out, t, bar, rnd) {
  const chord = CHORDS[bar % 4], swing = (i) => (i % 2 ? BEAT * 0.58 : 0) + Math.floor(i / 2) * BEAT;
  const keys = ctx.createBiquadFilter();
  keys.type = "lowpass"; keys.frequency.value = 1600; keys.connect(out);
  for (const at of [0, BEAT * 1.58]) for (const m of chord) {   // soft keys on 1 and the swung "and" of 2
    tone(ctx, keys, t + at + Math.random() * 0.015, hz(m), { peak: 0.07, attack: 0.012, decay: 2.2 });
    tone(ctx, keys, t + at, hz(m), { type: "triangle", peak: 0.025, attack: 0.012, decay: 1.4, detune: 7 });
  }
  tone(ctx, out, t, hz(chord[0] - 24), { peak: 0.16, attack: 0.02, decay: BEAT * 1.6 });          // bass
  tone(ctx, out, t + BEAT * 2, hz(chord[0] - 24 + 7), { peak: 0.12, attack: 0.02, decay: BEAT * 1.4 });
  for (const at of [0, BEAT * 2.58]) {                                                            // kick
    const o = ctx.createOscillator(), g = env(ctx, out, t + at, 0.32, 0.003, 0.28);
    o.frequency.setValueAtTime(115, t + at); o.frequency.exponentialRampToValueAtTime(45, t + at + 0.12);
    o.connect(g); o.start(t + at); o.stop(t + at + 0.35);
  }
  for (const at of [BEAT, BEAT * 3]) hiss(ctx, out, t + at, { freq: 1800, q: 0.8, peak: 0.14, attack: 0.002, decay: 0.16 });   // soft snare
  for (let i = 0; i < 8; i++) hiss(ctx, out, t + swing(i), { type: "highpass", freq: 7000, peak: i % 2 ? 0.012 : 0.02, decay: 0.03 });
  for (let b = 0; b < 4; b++) if (rnd() < 0.45) {                                                // a few melody notes from the chord
    const m = chord[Math.floor(rnd() * 4)] + 12;
    tone(ctx, keys, t + b * BEAT + (rnd() < 0.5 ? 0 : BEAT * 0.58), hz(m), { peak: 0.06, attack: 0.01, decay: 0.9 });
  }
  for (let k = 0; k < 6; k++) hiss(ctx, out, t + rnd() * BAR, { type: "highpass", freq: 3000, peak: 0.02 + rnd() * 0.03, decay: 0.004 });   // crackle
}
function crackleBed(ctx, out) {   // quiet looping vinyl noise under the music
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise(ctx); s.loop = true; f.type = "bandpass"; f.frequency.value = 1200; f.Q.value = 0.4; g.gain.value = 0.006;
  s.connect(f).connect(g).connect(out); s.start();
  return s;
}
function chain(ctx) {   // master: warm lowpass; separate music and sfx levels
  const master = ctx.createGain(), warm = ctx.createBiquadFilter(), music = ctx.createGain(), sfx = ctx.createGain();
  warm.type = "lowpass"; warm.frequency.value = 5200;
  music.connect(warm); warm.connect(master); sfx.connect(master); master.connect(ctx.destination);
  master.gain.value = 0.9; music.gain.value = 0.8;
  return { master, music, sfx };
}
function seeded(seed) { let a = seed; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---- live player ----
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(`puzzledesk.${k}`); localStorage.setItem(`puzzledesk.${k}`, v); } catch {} };
export const audio = {
  ctx: null, on: { music: pref("music") !== "0", sfx: pref("sfx") !== "0" }, stats: { bars: 0, sfx: 0 },
  // call from a user gesture (browsers keep audio locked until then)
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.bus = chain(this.ctx);
      if (MUTED) this.bus.master.gain.value = 0;
      this.bus.music.gain.value = this.on.music ? 0.8 : 0;
      this.bus.sfx.gain.value = this.on.sfx ? 1 : 0;
      this.rnd = seeded(7); this.bar = 0; this.next = this.ctx.currentTime + 0.1;
      crackleBed(this.ctx, this.bus.music);
      setInterval(() => this.schedule(), 100);
    }
    if (this.ctx.state === "suspended" && !document.hidden) this.ctx.resume();
  },
  schedule() {
    if (!this.ctx || this.ctx.state !== "running") return;
    if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.05;   // after a pause: no burst of late bars
    while (this.next < this.ctx.currentTime + 0.6) {
      if (this.on.music) { musicBar(this.ctx, this.bus.music, this.next, this.bar, this.rnd); this.stats.bars++; }
      this.bar++; this.next += BAR;
    }
  },
  play(name) {
    if (!this.ctx || !this.on.sfx || this.ctx.state !== "running") return;
    voices[name](this.ctx, this.bus.sfx, this.ctx.currentTime + 0.005);
    this.stats.sfx++;
  },
  set(kind, on) {
    this.on[kind] = on; pref(kind, on ? "1" : "0");
    if (this.ctx) this.bus[kind].gain.setTargetAtTime(on ? (kind === "music" ? 0.8 : 1) : 0, this.ctx.currentTime, 0.15);
  },
  pause(hidden) { if (!this.ctx) return; if (hidden) this.ctx.suspend(); else this.ctx.resume(); },
};

// ---- offline preview: N seconds of music with the SFX sprinkled in, as a WAV data URL ----
export async function renderPreview(seconds = 24) {
  const rate = 44100, ctx = new OfflineAudioContext(2, rate * seconds, rate), bus = chain(ctx), rnd = seeded(7);
  crackleBed(ctx, bus.music);
  for (let bar = 0, t = 0.1; t < seconds; bar++, t += BAR) musicBar(ctx, bus.music, t, bar, rnd);
  for (const [name, t] of [["pick", 2], ["click", 2.6], ["pick", 4], ["click", 4.5], ["pick", 6], ["click", 6.4], ["chime", 6.5], ["finish", seconds - 6]]) voices[name](ctx, bus.sfx, t);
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
