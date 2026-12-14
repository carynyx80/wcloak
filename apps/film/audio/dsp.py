"""Small offline DSP toolkit for the Qcloak film score.

Everything is numpy/scipy, sample accurate at 48 kHz, stereo signals are
arrays shaped (2, n). No samples, no external services: every sound in the
film is built from the oscillators, noise and filters in this file.
"""
from __future__ import annotations

import os
import wave

import numpy as np
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR = 48000
DUR = 72.0
N = 3_456_000  # exactly 72.000 s
BPM = 120.0
BEAT = 60.0 / BPM  # 0.5 s
BAR = 4 * BEAT  # 2.0 s
STEP = BEAT / 4  # one 16th note, 0.125 s
TAU = 2.0 * np.pi


def smp(t: float) -> int:
    """Seconds to the nearest sample index."""
    return int(round(t * SR))


def mtof(m):
    return 440.0 * 2.0 ** ((np.asarray(m, dtype=float) - 69.0) / 12.0)


def db(x):
    return 10.0 ** (np.asarray(x, dtype=float) / 20.0)


def todb(x):
    return 20.0 * np.log10(np.maximum(np.abs(x), 1e-12))


def rng(seed: int) -> np.random.Generator:
    return np.random.default_rng(seed)


def tvec(n: int) -> np.ndarray:
    return np.arange(n) / SR


# ---------------------------------------------------------------- oscillators


def phase(freq, n: int, ph0: float = 0.0):
    """Normalised phase in [0, 1) and per-sample increment for a (possibly
    time varying) frequency."""
    inc = np.broadcast_to(np.asarray(freq, dtype=float) / SR, (n,))
    ph = ph0 + np.concatenate(([0.0], np.cumsum(inc[:-1])))
    return ph % 1.0, inc


def _blep(t, dt):
    """polyBLEP residual for a unit step at phase 0."""
    y = np.zeros_like(t)
    m = t < dt
    x = t[m] / dt[m]
    y[m] = 2 * x - x * x - 1.0
    m = t > 1.0 - dt
    x = (t[m] - 1.0) / dt[m]
    y[m] = x * x + 2 * x + 1.0
    return y


def saw(freq, n, ph0=0.0):
    t, dt = phase(freq, n, ph0)
    return 2.0 * t - 1.0 - _blep(t, dt)


def square(freq, n, ph0=0.0, pw=0.5):
    t, dt = phase(freq, n, ph0)
    y = np.where(t < pw, 1.0, -1.0)
    y += _blep(t, dt)
    y -= _blep((t + 1.0 - pw) % 1.0, dt)
    return y


def sine(freq, n, ph0=0.0):
    t, _ = phase(freq, n, ph0)
    return np.sin(TAU * t)


def white(n, seed, ch=1):
    r = rng(seed)
    return r.standard_normal((ch, n)) if ch > 1 else r.standard_normal(n)


def pink(n, seed, ch=1):
    """Paul Kellet's pink filter, vectorised as three one-pole lowpasses."""
    w = white(n, seed, ch)
    b0 = signal.lfilter([0.099046], [1, -0.99765], w, axis=-1)
    b1 = signal.lfilter([0.2965164], [1, -0.963], w, axis=-1)
    b2 = signal.lfilter([1.0526913], [1, -0.57], w, axis=-1)
    y = (b0 + b1 + b2 + w * 0.1848) * 0.18
    return y / (np.std(y) + 1e-12) * 0.3


# ---------------------------------------------------------------- envelopes


def adsr(gate, a, d, s, r, curve=4.0):
    """Envelope of length gate+r seconds. Sine shaped attack, exponential
    decay to sustain, exponential release that is forced to exactly 0."""
    ng, nr = smp(gate), smp(r)
    n = ng + nr
    t = tvec(n)
    e = np.empty(n)
    att = t < a
    if a > 0:
        e[att] = np.sin(0.5 * np.pi * t[att] / a)
    rest = ~att
    e[rest] = s + (1.0 - s) * np.exp(-(t[rest] - a) * curve / max(d, 1e-4))
    if nr > 0:
        g = e[ng - 1] if ng > 0 else 0.0
        tr = t[ng:] - gate
        e[ng:] = g * np.exp(-tr * curve / r) * (1.0 - tr / r)
    return e


def perc(n, attack=0.002, decay=0.2, hold=0.0):
    """Percussive envelope: short sine attack, optional hold, exponential decay,
    with the last 5 ms forced to zero."""
    t = tvec(n)
    e = np.exp(-np.maximum(t - attack - hold, 0) / decay)
    if attack > 0:
        m = t < attack
        e[m] = np.sin(0.5 * np.pi * t[m] / attack)
    return fade(e, 0, 0.005)


def fade(x, fin=0.002, fout=0.005):
    """Raised cosine fades on both ends (works for mono or stereo)."""
    x = np.array(x, dtype=float, copy=True)
    n = x.shape[-1]
    a, b = min(smp(fin), n), min(smp(fout), n)
    if a > 0:
        x[..., :a] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    if b > 0:
        x[..., n - b:] *= 0.5 + 0.5 * np.cos(np.pi * (np.arange(b) + 1) / b)
    return x


# ---------------------------------------------------------------- filters


def biquad(kind, f, q=0.707, gain_db=0.0):
    """RBJ cookbook biquad coefficients."""
    f = float(np.clip(f, 10.0, SR * 0.47))
    w = TAU * f / SR
    cw, sw = np.cos(w), np.sin(w)
    al = sw / (2 * q)
    A = 10 ** (gain_db / 40)
    if kind == "lp":
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]
        a = [1 + al, -2 * cw, 1 - al]
    elif kind == "hp":
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
        a = [1 + al, -2 * cw, 1 - al]
    elif kind == "bp":  # 0 dB peak gain
        b = [al, 0.0, -al]
        a = [1 + al, -2 * cw, 1 - al]
    elif kind == "peak":
        b = [1 + al * A, -2 * cw, 1 - al * A]
        a = [1 + al / A, -2 * cw, 1 - al / A]
    elif kind in ("lowshelf", "highshelf"):
        sq = 2 * np.sqrt(A) * al
        if kind == "lowshelf":
            b = [A * ((A + 1) - (A - 1) * cw + sq), 2 * A * ((A - 1) - (A + 1) * cw), A * ((A + 1) - (A - 1) * cw - sq)]
            a = [(A + 1) + (A - 1) * cw + sq, -2 * ((A - 1) + (A + 1) * cw), (A + 1) + (A - 1) * cw - sq]
        else:
            b = [A * ((A + 1) + (A - 1) * cw + sq), -2 * A * ((A - 1) + (A + 1) * cw), A * ((A + 1) + (A - 1) * cw - sq)]
            a = [(A + 1) - (A - 1) * cw + sq, 2 * ((A - 1) - (A + 1) * cw), (A + 1) - (A - 1) * cw - sq]
    else:
        raise ValueError(kind)
    b, a = np.array(b), np.array(a)
    return b / a[0], a / a[0]


def filt(x, kind, f, q=0.707, gain_db=0.0, order=1):
    b, a = biquad(kind, f, q, gain_db)
    y = x
    for _ in range(order):
        y = signal.lfilter(b, a, y, axis=-1)
    return y


def sweep(x, kind, freqs, q=0.707, block=64):
    """Time-varying biquad: coefficients updated every `block` samples,
    filter state carried across blocks. `freqs` is per-sample cutoff."""
    n = x.shape[-1]
    freqs = np.broadcast_to(np.asarray(freqs, dtype=float), (n,))
    y = np.empty_like(x, dtype=float)
    zi = np.zeros(x.shape[:-1] + (2,))
    for i in range(0, n, block):
        j = min(i + block, n)
        b, a = biquad(kind, freqs[(i + j) // 2], q)
        y[..., i:j], zi = signal.lfilter(b, a, x[..., i:j], axis=-1, zi=zi)
    return y


def one_pole_lp(x, f):
    a = np.exp(-TAU * f / SR)
    return signal.lfilter([1 - a], [1, -a], x, axis=-1)


# ---------------------------------------------------------------- stereo helpers


def pan(x, p):
    """Constant power pan of a mono signal, p in [-1, 1]; centre = unity."""
    th = (p + 1) * np.pi / 4
    return np.vstack([x * np.cos(th), x * np.sin(th)]) * np.sqrt(2)


def balance(x, p):
    th = (p + 1) * np.pi / 4
    return np.vstack([x[0] * np.cos(th) * np.sqrt(2), x[1] * np.sin(th) * np.sqrt(2)])


def stereo(x):
    return x if x.ndim == 2 else np.vstack([x, x])


def mono_below(x, f=120.0):
    """Make the low end mono: high-pass the side channel (4th order)."""
    m = 0.5 * (x[0] + x[1])
    s = 0.5 * (x[0] - x[1])
    s = filt(s, "hp", f, 0.707, order=2)
    return np.vstack([m + s, m - s])


def width(x, w):
    m = 0.5 * (x[0] + x[1])
    s = 0.5 * (x[0] - x[1]) * w
    return np.vstack([m + s, m - s])


def sat(x, drive=1.0):
    """Soft saturation, unity small-signal gain."""
    return np.tanh(x * drive) / drive


def bitcrush(x, bits=6, hold=4):
    q = 2.0 ** (bits - 1)
    y = np.round(x * q) / q
    if hold > 1:
        idx = (np.arange(y.shape[-1]) // hold) * hold
        y = y[..., idx]
    return y


def resample_speed(x, speed):
    """Play a signal at a different speed (pitch shifts with it)."""
    n = x.shape[-1]
    m = max(2, int(n / speed))
    src = np.arange(m) * speed
    if x.ndim == 1:
        return np.interp(src, np.arange(n), x)
    return np.vstack([np.interp(src, np.arange(n), c) for c in x])


# ---------------------------------------------------------------- timeline buffer


class Bus:
    """A stereo timeline of the full film length."""

    def __init__(self, n=N):
        self.x = np.zeros((2, n))

    def add(self, sig, t, gain=1.0, p=0.0):
        sig = np.asarray(sig, dtype=float)
        if sig.ndim == 1:
            sig = pan(sig, p)
        elif p:
            sig = balance(sig, p)
        i0 = smp(t)
        n = sig.shape[1]
        a, b = max(0, i0), min(self.x.shape[1], i0 + n)
        if b > a:
            self.x[:, a:b] += gain * sig[:, a - i0:b - i0]

    def add_at(self, sig, i0, gain=1.0):
        n = sig.shape[1]
        a, b = max(0, i0), min(self.x.shape[1], i0 + n)
        if b > a:
            self.x[:, a:b] += gain * sig[:, a - i0:b - i0]


# ---------------------------------------------------------------- reverb and delay


def make_ir(length, rt60, seed, predelay=0.015, lo_mult=1.25, hi_mult=0.45, hi_cut=10000.0, early=10):
    """Synthetic stereo impulse response: decorrelated noise per channel with
    frequency dependent decay (three bands), smooth build up, sparse early
    reflections, predelay. Normalised to unit energy per channel."""
    r = rng(seed)
    n = smp(length)
    t = tvec(n)
    ir = np.zeros((2, n))
    for ch in range(2):
        w = r.standard_normal(n)
        lo = filt(w, "lp", 350.0)
        hi = filt(w, "hp", 3500.0)
        mid = w - lo - hi
        ir[ch] = (lo * 10 ** (-3 * t / (rt60 * lo_mult))
                  + mid * 10 ** (-3 * t / rt60)
                  + hi * 10 ** (-3 * t / (rt60 * hi_mult)))
    ir = filt(ir, "lp", hi_cut)
    ir *= 1.0 - np.exp(-t / 0.018)
    for _ in range(early):
        d = r.uniform(0.004, 0.06)
        g = 0.9 * np.exp(-d / 0.04) * r.choice([-1, 1])
        ch = r.integers(0, 2)
        ir[ch, smp(d)] += g * np.sqrt(np.mean(ir[ch, : smp(0.08)] ** 2)) * 6
    ir = fade(ir, 0, length * 0.15)
    ir = np.concatenate([np.zeros((2, smp(predelay))), ir], axis=1)
    ir /= np.sqrt(np.sum(ir ** 2, axis=1, keepdims=True))
    return ir


def convolve(x, ir):
    n = x.shape[-1]
    out = np.zeros((2, n))
    for ch in range(2):
        out[ch] = signal.oaconvolve(x[ch], ir[ch])[:n]
    return out


def pingpong(x, delay, fb=0.4, lp=4000.0, hp=250.0, repeats=12):
    """Ping-pong delay fed from the mono sum. Each repeat is filtered once
    more (darker echoes) and alternates sides."""
    n = x.shape[-1]
    d = smp(delay)
    e = filt(0.5 * (x[0] + x[1]), "hp", hp)
    out = np.zeros((2, n))
    g = 1.0
    for k in range(1, repeats + 1):
        e = filt(e, "lp", lp, 0.6)
        sh = k * d
        if sh >= n:
            break
        out[(k - 1) % 2, sh:] += g * e[: n - sh]
        g *= fb
    return out


# ---------------------------------------------------------------- dynamics


def duck_env(times, depth=0.6, release=0.2, pre=0.003, n=N, depths=None):
    """Sidechain style gain curve from a list of trigger times: a short raised
    cosine dip that starts `pre` before each hit and recovers over `release`."""
    g = np.ones(n)
    L = smp(pre + release)
    tt = tvec(L) - pre
    shape = np.where(tt < 0, 0.5 - 0.5 * np.cos(np.pi * (tt + pre) / pre),
                     0.5 + 0.5 * np.cos(np.pi * np.clip(tt / release, 0, 1)))
    for k, t in enumerate(times):
        dep = depth if depths is None else depths[k]
        i0 = smp(t - pre)
        a, b = max(0, i0), min(n, i0 + L)
        if b > a:
            g[a:b] = np.minimum(g[a:b], 1.0 - dep * shape[a - i0:b - i0])
    return g


def compress(x, thr_db=-18.0, ratio=2.0, att=0.01, rel=0.15, knee=6.0, block=64):
    """Feed-forward RMS compressor (stereo linked), gain smoothed in dB at a
    block control rate, interpolated back to audio rate."""
    n = x.shape[-1]
    nb = int(np.ceil(n / block))
    pad = nb * block - n
    p = np.pad(np.max(np.abs(x), axis=0), (0, pad))
    lv = todb(np.sqrt(np.mean(p.reshape(nb, block) ** 2, axis=1)))
    over = lv - thr_db
    gr = np.where(over <= -knee / 2, 0.0,
                  np.where(over >= knee / 2, -over * (1 - 1 / ratio),
                           -(1 - 1 / ratio) * (over + knee / 2) ** 2 / (2 * knee)))
    aa = np.exp(-block / (att * SR))
    ar = np.exp(-block / (rel * SR))
    cur = 0.0
    sm = np.empty(nb)
    for i in range(nb):
        c = aa if gr[i] < cur else ar
        cur = c * cur + (1 - c) * gr[i]
        sm[i] = cur
    centres = (np.arange(nb) + 0.5) * block
    g = db(np.interp(np.arange(n), centres, sm))
    return x * g, sm


def true_peak_env(x, os=4):
    """Per-sample absolute peak including inter-sample peaks (4x oversampled)."""
    up = signal.resample_poly(x, os, 1, axis=-1)
    a = np.max(np.abs(up), axis=0)
    n = x.shape[-1]
    a = a[: n * os].reshape(n, os).max(axis=1)
    return np.maximum(a, np.max(np.abs(x), axis=0))


def limiter(x, ceiling_db=-1.3, lookahead=0.004, release=0.12):
    """Look-ahead brickwall limiter on true peak. Gain = min over a forward
    window, exponential release (computed in closed form with a cumulative
    max in the log domain), then a trailing moving average for a smooth
    attack that always reaches the required gain before the peak."""
    n = x.shape[-1]
    ceil = db(ceiling_db)
    pk = true_peak_env(x)
    g = np.minimum(1.0, ceil / np.maximum(pk, 1e-12))
    L = smp(lookahead)
    gm = minimum_filter1d(g, size=2 * L + 1, origin=-L, mode="nearest")
    red = np.maximum(1.0 - gm, 1e-9)
    la = -1.0 / (release * SR)
    idx = np.arange(n)
    lr = np.maximum.accumulate(np.log(red) - idx * la) + idx * la
    gr = 1.0 - np.exp(lr)
    gs = uniform_filter1d(gr, size=L, origin=(L - 1) // 2, mode="nearest")
    gs = np.minimum(gs, 1.0)
    y = x * gs
    return np.clip(y, -ceil, ceil), gs


# ---------------------------------------------------------------- loudness


def _kweight(x):
    b1 = [1.53512485958697, -2.69169618940638, 1.19839281085285]
    a1 = [1.0, -1.69065929318241, 0.73248077421585]
    b2 = [1.0, -2.0, 1.0]
    a2 = [1.0, -1.99004745483398, 0.99007225036621]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x, axis=-1), axis=-1)


def lufs(x):
    """Integrated loudness, ITU-R BS.1770-4 (gated)."""
    y = _kweight(x)
    blk, hop = smp(0.4), smp(0.1)
    n = y.shape[-1]
    sq = np.cumsum(np.concatenate([np.zeros((2, 1)), y ** 2], axis=1), axis=1)
    starts = np.arange(0, n - blk + 1, hop)
    z = (sq[:, starts + blk] - sq[:, starts]) / blk
    lk = -0.691 + 10 * np.log10(np.maximum(z.sum(axis=0), 1e-20))
    m = lk > -70
    if not m.any():
        return -np.inf
    rel = -0.691 + 10 * np.log10(z[:, m].sum(axis=0).mean()) - 10
    m2 = m & (lk > rel)
    return -0.691 + 10 * np.log10(z[:, m2].sum(axis=0).mean())


# ---------------------------------------------------------------- io


def write_wav(path, x, bits=24):
    """Write stereo PCM atomically (temp file + rename)."""
    x = np.asarray(x, dtype=float)
    tmp = path + ".tmp"
    if bits == 24:
        q = np.ascontiguousarray(np.round(np.clip(x.T, -1.0, 1.0 - 2 ** -23) * (2 ** 23 - 1)).astype("<i4"))
        raw = q.view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
        sw = 3
    else:
        q = np.ascontiguousarray(np.round(np.clip(x.T, -1.0, 1.0 - 2 ** -15) * (2 ** 15 - 1)).astype("<i2"))
        raw = q.tobytes()
        sw = 2
    with wave.open(tmp, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(sw)
        w.setframerate(SR)
        w.writeframes(raw)
    os.replace(tmp, path)


def read_wav(path):
    with wave.open(path, "rb") as w:
        sw, ch, n = w.getsampwidth(), w.getnchannels(), w.getnframes()
        raw = w.readframes(n)
    if sw == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3)
        v = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        v = np.where(v >= 2 ** 23, v - 2 ** 24, v) / float(2 ** 23 - 1)
    else:
        v = np.frombuffer(raw, dtype="<i2") / float(2 ** 15 - 1)
    return v.reshape(-1, ch).T
