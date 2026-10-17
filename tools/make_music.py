"""CC0 music (docs/music-licenses.md) -> seamless loops for the music picker.
python3 tools/make_music.py [kbps=48] [max_loop_s=95] [min_loop_s=75]
  reads  art/music-src/*.{ogg,mp3} (gitignored downloads)
  writes assets/music/<id>.m4a  (AAC; loop = audio[start:start+L], first 0.4 s cross-faded with what follows the end)
Picks start (0-12 s) and loop length (min .. max) where the loudness envelope after the end best matches the start.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "art/music-src", ROOT / "assets/music"
TRACKS = {"chill-lofi-inspired": "chill-lofi-inspired.ogg", "lofi-loop": "lofi-hip-hop-loop.ogg", "chill-out-theme": "chill-out-theme.mp3"}
SR, HOP = 44100, 441   # 10 ms envelope frames
TARGET_DB = -27.0      # music RMS level; the synth tracks sit around -29 dBFS


def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2)


def envelope(x):
    m = x.mean(axis=1)
    n = len(m) // HOP
    return np.sqrt((m[: n * HOP].reshape(n, HOP) ** 2).mean(axis=1))


def best_loop(x, lo, hi):
    env = envelope(x)
    env = (env - env.mean()) / (env.std() + 1e-9)
    win = 800                                   # compare 8 s of envelope
    best = (-9, 0, 0)
    for s in range(0, 1201, 25):                # start 0..12 s
        a = env[s : s + win]
        for L in range(lo * 100, hi * 100 + 1, 1):
            b = env[s + L : s + L + win]
            if len(b) < win: break
            c = float(np.dot(a, b)) / win
            if c > best[0]: best = (c, s, L)
    return best


LOOPS = {}


def main():
    kbps = int(sys.argv[1]) if len(sys.argv) > 1 else 48
    hi = int(sys.argv[2]) if len(sys.argv) > 2 else 95
    lo = int(sys.argv[3]) if len(sys.argv) > 3 else 75
    OUT.mkdir(parents=True, exist_ok=True)
    fade = int(0.4 * SR)
    for tid, name in TRACKS.items():
        x = decode(SRC / name)
        score, s, L = best_loop(x, lo, min(hi, int(len(x) / SR) - 10))
        s0, n = s * HOP, L * HOP
        # fine-tune the length on the waveform (+-50 ms) so the beat lines up exactly at the seam
        m, w = x.mean(axis=1), int(0.08 * SR)
        head = m[s0 : s0 + w]
        n = max(range(n - 2205, n + 2206, 4), key=lambda k: float(np.dot(head, m[s0 + k : s0 + k + w])))
        loop = x[s0 : s0 + n].copy()
        t = np.linspace(0, 1, fade, dtype=np.float32)[:, None]
        loop[:fade] = x[s0 + n : s0 + n + fade] * (1 - t) + loop[:fade] * t   # the end flows into the start
        rms = float(np.sqrt((loop ** 2).mean()))
        loop *= min(4.0, 10 ** (TARGET_DB / 20) / max(rms, 1e-6))   # same loudness as the synth tracks
        np.clip(loop, -0.98, 0.98, out=loop)
        tmp = OUT / f"{tid}.f32"
        tmp.write_bytes(loop.astype(np.float32).tobytes())
        out = OUT / f"{tid}.m4a"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", str(tmp),
                        "-c:a", "aac", "-b:a", f"{kbps}k", "-movflags", "+faststart", str(out)], check=True)
        tmp.unlink()
        seam = float(np.abs(loop[-1] - loop[0]).max())
        LOOPS[tid] = round(n / SR, 4)
        print(f"{out.relative_to(ROOT)}  start {s / 100:.2f}s  loop {n / SR:.2f}s  match {score:.2f}  seam jump {seam:.3f}  {out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
    print("loop lengths (s):", LOOPS)
