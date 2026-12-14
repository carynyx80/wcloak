"""Render the Qcloak film soundtrack.

    python3 apps/film/audio/build.py

Writes apps/film/audio/out/{music,sfx,mix}.wav (48 kHz, 24-bit PCM stereo,
exactly 72.000 s) and cues.json. Deterministic: every random source is seeded.
"""
from __future__ import annotations

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)  # works under `python3 -I` too

import numpy as np  # noqa: E402

import music  # noqa: E402
import sfx  # noqa: E402
from dsp import N, SR, compress, db, filt, limiter, lufs, mono_below, smp, todb, write_wav  # noqa: E402

OUT = os.path.join(HERE, "out")
TARGET_LUFS = -14.0
CEILING_DBTP = -1.3  # limiter ceiling; leaves margin under the -1 dBTP spec


def end_fade(n=N, t0=70.0, t1=71.5):
    g = np.ones(n)
    a, b = smp(t0), smp(t1)
    g[a:b] = 0.5 + 0.5 * np.cos(np.pi * np.arange(b - a) / (b - a))
    g[b:] = 0.0
    return g


def hard_silence(x):
    """Guarantee digital silence in the cut (21.75-22.0) and after 71.8."""
    x[:, smp(21.75):smp(22.0)] = 0.0
    x[:, smp(71.8):] = 0.0
    return x


def master(music_x, sfx_x):
    m = filt(music_x, "hp", 22.0, order=2)
    m, _ = compress(m, thr_db=-20.0, ratio=1.8, att=0.015, rel=0.18, knee=8.0)
    m *= end_fade(t0=69.6, t1=71.5)
    s = filt(sfx_x, "hp", 30.0, order=2) * end_fade(t0=71.35, t1=71.8)
    m, s = mono_below(m, 120.0), mono_below(s, 120.0)
    x = m + s
    g = db(TARGET_LUFS - lufs(x))
    for _ in range(5):
        y, _ = limiter(x * g, CEILING_DBTP)
        y = hard_silence(y)
        L = lufs(y)
        if abs(L - TARGET_LUFS) < 0.05:
            break
        g *= db(TARGET_LUFS - L)
    ms, _ = limiter(m * g, CEILING_DBTP)
    ss, _ = limiter(s * g, CEILING_DBTP)
    return y, hard_silence(ms), hard_silence(ss), g


def main():
    t0 = time.time()
    os.makedirs(OUT, exist_ok=True)
    S = music.build()
    mus, stems = music.render(S)
    print(f"music rendered {time.time() - t0:.1f}s", flush=True)
    fx, fx_cues = sfx.build()
    print(f"sfx rendered {time.time() - t0:.1f}s", flush=True)
    mix, ms, ss, g = master(mus, fx)
    assert mix.shape == (2, N)
    write_wav(os.path.join(OUT, "music.wav"), ms)
    write_wav(os.path.join(OUT, "sfx.wav"), ss)
    write_wav(os.path.join(OUT, "mix.wav"), mix)
    cues = sorted(S.cues + fx_cues, key=lambda c: (c["t"], c["stem"]))
    with open(os.path.join(OUT, "cues.json.tmp"), "w") as f:
        json.dump({"sample_rate": SR, "duration_s": N / SR, "samples": N, "bpm": 120, "key": "D minor",
                   "cues": cues}, f, indent=1)
    os.replace(os.path.join(OUT, "cues.json.tmp"), os.path.join(OUT, "cues.json"))
    print(f"master gain {todb(g):+.1f} dB, integrated {lufs(mix):.2f} LUFS (internal meter), "
          f"sample peak {todb(np.max(np.abs(mix))):.2f} dBFS")
    # per-section levels
    for a, b, name in ((0, 6, "s1"), (6, 14, "s2"), (14, 21.75, "s3 build"), (21.75, 22, "SILENCE"),
                       (22, 24, "s4"), (24, 34, "drop"), (34, 44, "s6"), (44, 52, "s7"), (52, 60, "s8"),
                       (60, 66, "s9"), (66, 71.8, "s10"), (71.8, 72, "END")):
        seg = mix[:, smp(a):smp(b)]
        rms = todb(np.sqrt(np.mean(seg ** 2)) + 1e-12)
        pk = todb(np.max(np.abs(seg)) + 1e-12)
        parts = "  ".join(f"{k}:{todb(np.sqrt(np.mean(v[:, smp(a):smp(b)] ** 2)) + 1e-12) + todb(g):6.1f}"
                          for k, v in stems.items())
        print(f"{name:9s} {a:6.2f}-{b:6.2f}  rms {rms:6.1f}  peak {pk:6.1f}  | {parts}")
    print(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
