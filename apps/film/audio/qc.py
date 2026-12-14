"""Analytic quality control for the rendered soundtrack.

    python3 apps/film/audio/qc.py [out_dir_for_pngs]

Checks: length, DC offset, clipping, silence windows, drop energy jump,
stereo correlation, low-end mono, click candidates; renders spectrograms and
a level plot (needs matplotlib).
"""
from __future__ import annotations

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402
from scipy import signal  # noqa: E402

from dsp import N, SR, filt, read_wav, smp, todb  # noqa: E402


def rms_db(x):
    return float(todb(np.sqrt(np.mean(x ** 2)) + 1e-15))


def main():
    png_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "out", "qc")
    os.makedirs(png_dir, exist_ok=True)
    x = read_wav(os.path.join(HERE, "out", "mix.wav"))
    print(f"samples {x.shape[1]} (expected {N}) -> {'OK' if x.shape[1] == N else 'BAD'}")
    print(f"DC offset L {np.mean(x[0]):+.2e} R {np.mean(x[1]):+.2e}")
    clip = int(np.sum(np.abs(x) > 0.999))
    print(f"samples at/over 0.999: {clip}")
    for a, b, name in ((21.75, 22.0, "cut silence"), (71.8, 72.0, "end silence")):
        seg = x[:, smp(a):smp(b)]
        print(f"{name} {a}-{b}: peak {todb(np.max(np.abs(seg)) + 1e-15):.1f} dBFS")

    # short-term energy, biggest jumps between adjacent 250 ms windows
    w = smp(0.25)
    e = np.array([rms_db(x[:, i:i + w]) for i in range(0, N, w)])
    jumps = sorted(((e[k + 1] - e[k], (k + 1) * 0.25) for k in range(len(e) - 1) if e[k] > -100), reverse=True)
    print("largest 250ms energy jumps (dB, at s):", [(round(j, 1), t) for j, t in jumps[:5]])
    pre = rms_db(x[:, smp(22.0):smp(24.0)])
    post = rms_db(x[:, smp(24.0):smp(26.0)])
    print(f"drop: 22-24 rms {pre:.1f} dB -> 24-26 rms {post:.1f} dB (+{post - pre:.1f})")

    # stereo / low end
    for a, b in ((0, 14), (14, 21.75), (22, 24), (24, 34), (34, 44), (44, 52), (52, 60), (60, 66), (66, 71.8)):
        seg = x[:, smp(a):smp(b)]
        c = np.corrcoef(seg[0], seg[1])[0, 1]
        m = 0.5 * (seg[0] + seg[1])
        s = 0.5 * (seg[0] - seg[1])
        lo_s = filt(s, "lp", 120, order=2)
        lo_m = filt(m, "lp", 120, order=2)
        print(f"{a:5.1f}-{b:5.1f}  corr {c:+.2f}  side/mid {rms_db(s) - rms_db(m):6.1f} dB  "
              f"<120Hz side/mid {rms_db(lo_s) - rms_db(lo_m):6.1f} dB  rms {rms_db(seg):6.1f}")

    # octave band balance per section (dB relative to the section's 640-1280 Hz band)
    edges = [40, 80, 160, 320, 640, 1280, 2560, 5120, 10240, 18000]
    print("bands  " + " ".join(f"{e:>6d}" for e in edges[:-1]))
    for a, b in ((0, 14), (14, 21.75), (24, 34), (34, 44), (44, 52), (52, 60), (60, 66), (66, 71.8)):
        seg = x[:, smp(a):smp(b)].mean(axis=0)
        f, P = signal.welch(seg, SR, nperseg=8192)
        bands = [10 * np.log10(P[(f >= lo) & (f < hi)].sum() + 1e-20) for lo, hi in zip(edges[:-1], edges[1:])]
        ref = bands[4]
        print(f"{a:4.0f}-{b:4.0f} " + " ".join(f"{v - ref:6.1f}" for v in bands))

    # click candidates: second difference spikes far above the local level, in quiet regions
    d2 = np.abs(np.diff(x.mean(axis=0), 2))
    loc = np.sqrt(np.abs(signal.fftconvolve(d2 ** 2, np.ones(smp(0.02)) / smp(0.02), mode="same"))) + 1e-9
    ratio = d2 / loc
    cand = np.where((ratio > 12) & (d2 > 1e-3))[0]
    times = []
    for i in cand:
        if not times or i / SR - times[-1] > 0.05:
            times.append(i / SR)
    print(f"click candidates (d2 > 12x local): {len(times)} -> {[round(t, 3) for t in times[:40]]}")

    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("matplotlib missing: no pngs")
        return
    m = x.mean(axis=0)

    def spec(a, b, name, fmax=16000, nper=2048):
        seg = m[smp(a):smp(b)]
        f, t, S = signal.spectrogram(seg, SR, nperseg=nper, noverlap=nper * 3 // 4, window="hann")
        S = 10 * np.log10(S + 1e-14)
        fig, ax = plt.subplots(figsize=(14, 5), dpi=90)
        ax.pcolormesh(t + a, f, S, vmin=S.max() - 90, vmax=S.max(), shading="auto", cmap="magma")
        ax.set_yscale("symlog", linthresh=200)
        ax.set_ylim(20, fmax)
        ax.set_xlabel("s")
        ax.set_ylabel("Hz")
        ax.set_title(name)
        for tt in range(int(a), int(b) + 1):
            if tt % 2 == 0:
                ax.axvline(tt, color="w", lw=0.3, alpha=0.4)
        fig.tight_layout()
        p = os.path.join(png_dir, f"spec_{name}.png")
        fig.savefig(p)
        plt.close(fig)
        print("wrote", p)

    spec(0, 72, "full", nper=4096)
    spec(0, 14, "intro")
    spec(13, 27, "build_cut_drop")
    spec(24, 36, "drop")
    spec(34, 52, "mid")
    spec(50, 64, "tension")
    spec(58, 72, "resolve_end")

    w = smp(0.05)
    lv = [rms_db(x[:, i:i + w]) for i in range(0, N, w)]
    pk = [float(todb(np.max(np.abs(x[:, i:i + w])) + 1e-15)) for i in range(0, N, w)]
    tt = np.arange(len(lv)) * 0.05
    fig, ax = plt.subplots(figsize=(14, 4), dpi=90)
    ax.plot(tt, lv, lw=0.8, label="rms 50ms")
    ax.plot(tt, pk, lw=0.5, alpha=0.6, label="peak")
    ax.set_ylim(-90, 0)
    ax.set_xticks(range(0, 73, 2))
    ax.grid(alpha=0.3)
    ax.legend()
    fig.tight_layout()
    p = os.path.join(png_dir, "levels.png")
    fig.savefig(p)
    plt.close(fig)
    print("wrote", p)


if __name__ == "__main__":
    main()


def cue_levels():
    """Peak of the sfx stem around each sfx cue (sanity check of SFX levels)."""
    import json
    sx = read_wav(os.path.join(HERE, "out", "sfx.wav"))
    mx = read_wav(os.path.join(HERE, "out", "music.wav"))
    cues = json.load(open(os.path.join(HERE, "out", "cues.json")))["cues"]
    for c in cues:
        if c["stem"] != "sfx":
            continue
        a, b = max(0, smp(c["t"]) - smp(0.02)), smp(c["t"]) + smp(0.4)
        print(f"{c['t']:7.3f} {c['name'][:40]:40s} sfx pk {todb(np.max(np.abs(sx[:, a:b])) + 1e-12):6.1f} "
              f"music rms {rms_db(mx[:, a:b]):6.1f}")


if __name__ == "__main__" and os.environ.get("QC_CUES"):
    cue_levels()
