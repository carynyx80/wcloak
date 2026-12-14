"""Instruments and drums, all synthesised from oscillators and noise."""
from __future__ import annotations

import numpy as np

from dsp import (SR, TAU, adsr, bitcrush, fade, filt, mtof, pan, perc, pink, rng, saw, sat,
                 sine, smp, square, sweep, tvec, white)

# ---------------------------------------------------------------- tonal


def supersaw(f, n, voices=7, detune=22.0, spread=0.85, seed=0, center_gain=1.4):
    """Detuned saw stack (cents), free running random phases, voices spread
    across the stereo field so that each detuned pair sits on opposite sides."""
    r = rng(seed)
    offs = np.linspace(-1, 1, voices) * detune
    offs += r.uniform(-0.12, 0.12, voices) * detune / max(voices - 1, 1)
    pans = np.linspace(-spread, spread, voices)
    order = np.argsort(np.abs(offs))
    out = np.zeros((2, n))
    for k, i in enumerate(order):
        g = center_gain if k == 0 else 1.0
        p = pans[i] * (1 if k % 2 else -1)
        out += pan(g * saw(f * 2 ** (offs[i] / 1200), n, r.random()), p)
    return out / np.sqrt(voices + center_gain ** 2 - 1)


def pad_chord(notes, gate, attack=1.5, release=1.5, cutoff=2500.0, cutoff_end=None, q=0.6,
              voices=7, detune=20.0, seed=0, sine_layer=0.35, spread=0.85, hp=130.0):
    """Supersaw chord through a (swept) low-pass, slow ADSR, plus a soft sine
    layer an octave below the top for warmth."""
    env = adsr(gate, attack, 0.6, 0.85, release)
    n = env.size
    x = np.zeros((2, n))
    for k, m in enumerate(notes):
        f = float(mtof(m))
        x += supersaw(f, n, voices, detune, spread, seed * 101 + k)
        x += sine_layer * np.vstack([sine(f, n, 0.1 * k)] * 2)
    x /= np.sqrt(len(notes))
    if cutoff_end is None:
        x = filt(x, "lp", cutoff, q, order=2)
    else:
        fc = cutoff * (cutoff_end / cutoff) ** np.linspace(0, 1, n)
        x = sweep(sweep(x, "lp", fc, q), "lp", fc, q)
    if hp:
        x = filt(x, "hp", hp, 0.7)
    return x * env


def fm_note(f, dur, vel=1.0, decay=1.2, release=0.3, ratio=1.0, index=1.8, idecay=0.25,
            ratio2=14.0, index2=0.5, idecay2=0.015, detune=3.0, attack=0.002):
    """Two-modulator FM voice: piano-ish with ratio 1 + 14, bell-ish with 3.5.
    The two output channels are a few cents apart for gentle width."""
    n = smp(dur + release)
    t = tvec(n)
    m = (index * np.exp(-t / idecay) * np.sin(TAU * f * ratio * t)
         + index2 * np.exp(-t / idecay2) * np.sin(TAU * f * ratio2 * t))
    out = np.vstack([np.sin(TAU * f * 2 ** (-detune / 1200) * t + m),
                     np.sin(TAU * f * 2 ** (detune / 1200) * t + m)])
    amp = np.exp(-t / decay)
    a = max(smp(attack), 1)
    amp[:a] *= np.sin(0.5 * np.pi * np.arange(a) / a)
    nd = smp(dur)
    rel = np.ones(n)
    rel[nd:] = 0.5 + 0.5 * np.cos(np.pi * np.arange(n - nd) / max(n - nd, 1))
    return out * amp * rel * vel


def lead_note(f, dur, vel=1.0, release=0.25, seed=0, bright=1.0):
    """Lead: three detuned saws + square sub, filter envelope, delayed vibrato."""
    env = adsr(dur, 0.006, 0.3, 0.75, release)
    n = env.size
    t = tvec(n)
    vib = 1.0 + (2 ** (14 / 1200) - 1) * np.sin(TAU * 5.3 * t) * np.clip((t - 0.25) / 0.4, 0, 1)
    r = rng(seed)
    l = saw(f * vib * 2 ** (-9 / 1200), n, r.random())
    c = saw(f * vib, n, r.random())
    rr = saw(f * vib * 2 ** (9 / 1200), n, r.random())
    sq = square(f * vib / 2, n, r.random())
    x = np.vstack([l + 0.7 * c + 0.35 * sq, rr + 0.7 * c + 0.35 * sq]) / 2.0
    fc = 700 + bright * 4200 * np.exp(-t / 0.22) + 1400 * bright
    x = sweep(x, "lp", fc, 0.9)
    return sat(x * env * vel, 1.2)


def pluck(f, dur, vel=1.0, decay=0.22, bright=1.0, seed=0, release=0.12):
    gate = adsr(dur, 0.002, 0.05, 1.0, release)
    n = gate.size
    t = tvec(n)
    r = rng(seed)
    x = 0.6 * square(f, n, r.random(), 0.35) + 0.6 * saw(f * 1.003, n, r.random())
    fc = 250 + bright * 5000 * np.exp(-t / 0.07)
    x = sweep(x, "lp", fc, 1.1)
    env = np.exp(-t / decay)
    env = fade(env * gate, 0.0, 0.004)
    return x * env * vel


def sub_note(f, dur, vel=1.0, attack=0.006, release=0.06, drive=1.6):
    """Sine sub with soft saturation for small-speaker audibility. Mono."""
    env = adsr(dur, attack, 0.1, 1.0, release)
    n = env.size
    x = sine(f, n, 0.0)
    x = 0.75 * x + 0.25 * sat(x, drive) * 1.2
    return x * env * vel


def midbass(f, dur, vel=1.0, decay=0.18, seed=0):
    gate = adsr(dur, 0.003, 0.05, 1.0, 0.04)
    n = gate.size
    t = tvec(n)
    x = saw(f, n, rng(seed).random()) + 0.5 * square(f * 0.5, n, 0.25)
    fc = 160 + 1600 * np.exp(-t / 0.05)
    x = sweep(x, "lp", fc, 1.3)
    env = np.exp(-t / decay) * gate
    return sat(x * env * vel, 1.8)


# ---------------------------------------------------------------- drums


def kick(vel=1.0, kind="hard", seed=0):
    """Pitched sine sweep body + click transient, soft clipped."""
    length = 0.55 if kind == "hard" else 0.4
    n = smp(length)
    t = tvec(n)
    if kind == "hard":
        f = 46 + 150 * np.exp(-t / 0.032) + 40 * np.exp(-t / 0.006)
        body = sine(f, n) * perc(n, 0.0008, 0.32)
        click = filt(white(n, seed) * np.exp(-t / 0.0025), "hp", 1800) * 0.35
        tone = sine(f * 2.0, n) * np.exp(-t / 0.02) * 0.15
        x = sat((body + click + tone) * 1.8, 1.3) / 1.4
    else:  # soft heartbeat kick for the intro
        f = 48 + 70 * np.exp(-t / 0.04)
        body = sine(f, n) * perc(n, 0.003, 0.22)
        x = filt(body, "lp", 220)
    return fade(x * vel, 0, 0.01)


def clap(vel=1.0, seed=0):
    n = smp(0.45)
    t = tvec(n)
    nz = white(n, seed, 2)
    env = np.zeros(n)
    for k, d in enumerate((0.0, 0.011, 0.022, 0.031)):
        i = smp(d)
        tt = t[i:] - d
        env[i:] += np.exp(-tt / (0.006 if k < 3 else 0.16)) * (0.8 if k < 3 else 1.0)
    x = filt(nz * env, "bp", 1150, 0.9)
    x += 0.3 * filt(nz * env, "bp", 2600, 1.4)
    x = filt(x, "hp", 350)
    return fade(x * vel * 1.4, 0, 0.02)


HAT_F = (205.3, 304.4, 369.6, 522.7, 540.0, 800.0)


def metal(n, scale=1.0):
    return sum(square(f * scale, n, 0.13 * k) for k, f in enumerate(HAT_F)) / 6.0


def hat(vel=1.0, open_=False, seed=0):
    dec = 0.22 if open_ else 0.035
    n = smp(dec * 5 + 0.01)
    t = tvec(n)
    m = metal(n, 1.0) * 0.7 + white(n, seed) * 0.5
    x = filt(filt(m, "bp", 10000, 0.8), "hp", 7000, order=2)
    x *= perc(n, 0.0005, dec)
    return x * vel * 2.2


def snare(vel=1.0, pitch=1.0, seed=0, decay=0.14):
    n = smp(0.35)
    t = tvec(n)
    f = (190 + 60 * np.exp(-t / 0.01)) * pitch
    body = sine(f, n) * perc(n, 0.0008, 0.06)
    nz = filt(white(n, seed), "bp", 3200 * pitch, 0.6) * perc(n, 0.0008, decay)
    return fade((0.6 * body + 1.2 * nz) * vel, 0, 0.01)


def tom(f0, vel=1.0):
    n = smp(0.4)
    t = tvec(n)
    f = f0 * (1 + 0.5 * np.exp(-t / 0.03))
    x = sine(f, n) * perc(n, 0.001, 0.16) + 0.1 * filt(white(n, int(f0)), "bp", f0 * 4, 2) * perc(n, 0.001, 0.03)
    return sat(x * vel * 1.4, 1.2)


def crash(length=2.6, vel=1.0, seed=0, decay=0.9):
    n = smp(length)
    t = tvec(n)
    r = rng(seed)
    x = np.zeros((2, n))
    for ch in range(2):
        m = sum(square(f, n, r.random()) for f in r.uniform(320, 1900, 14)) / 14
        nz = r.standard_normal(n)
        x[ch] = 0.6 * m + 0.6 * nz
    x = filt(filt(x, "hp", 4200, order=2), "peak", 8000, 0.8, 4)
    env = perc(n, 0.001, decay) * (0.6 + 0.4 * np.exp(-t / 0.08))
    return fade(x * env * vel, 0, 0.3)


def impact(vel=1.0, seed=0, length=2.4):
    """Cinematic boom: sub sine drop + low noise burst."""
    n = smp(length)
    t = tvec(n)
    f = 32 + 55 * np.exp(-t / 0.18)
    boom = sine(f, n) * perc(n, 0.002, 0.7)
    nz = filt(white(n, seed), "lp", 500, order=2) * perc(n, 0.001, 0.12) * 0.8
    x = sat((boom + nz) * 1.5, 1.4)
    return fade(x * vel, 0, 0.3)


def noise_riser(length, f0=300.0, f1=9000.0, seed=0, q=1.6, power=2.2):
    n = smp(length)
    s = np.linspace(0, 1, n)
    nz = white(n, seed, 2)
    fc = f0 * (f1 / f0) ** (s ** 1.3)
    x = sweep(nz, "bp", fc, q)
    return x * s ** power


def reverse(x):
    return x[..., ::-1].copy()


def glitch(stab, seed=0):
    """Stutter a short stab: a 1/32 slice, three 1/64 repeats that climb in
    pitch, then a bitcrushed half-speed tail. Total <= 0.24 s."""
    s32 = smp(0.0625)
    s64 = smp(0.03125)
    head = fade(stab[:, :s32], 0.001, 0.002)
    reps = [fade(stab[:, :s64], 0.0005, 0.002)]
    for k in (1, 2):
        rr = np.vstack([np.interp(np.arange(s64) * 2 ** (k * 3 / 12), np.arange(stab.shape[1]), c) for c in stab])
        reps.append(fade(rr, 0.0005, 0.002))
    tail_src = stab[:, : smp(0.05)]
    tail = np.vstack([np.interp(np.arange(smp(0.08)) * 0.5, np.arange(tail_src.shape[1]), c) for c in tail_src])
    tail = fade(bitcrush(tail, 5, 6), 0.001, 0.02)
    gaps = np.zeros((2, smp(0.006)))
    return np.concatenate([head, gaps] + sum([[r_, gaps] for r_ in reps], []) + [tail], axis=1)


VOWELS = {"a": ((800, 1.0, 80), (1150, 0.5, 90), (2900, 0.25, 120)),
          "o": ((450, 1.0, 70), (800, 0.4, 80), (2830, 0.1, 100)),
          "u": ((325, 1.0, 50), (700, 0.2, 60), (2530, 0.08, 100))}


def choir(notes, gate, vowel="a", attack=1.0, release=1.5, seed=0, voices=5):
    """Synthetic 'aah' pad: detuned saw stack with slow vibrato through three
    parallel formant band-passes."""
    env = adsr(gate, attack, 0.5, 0.9, release)
    n = env.size
    t = tvec(n)
    r = rng(seed)
    x = np.zeros((2, n))
    for k, m in enumerate(notes):
        f0 = float(mtof(m))
        for v in range(voices):
            vib = 1 + 0.004 * np.sin(TAU * r.uniform(4.5, 5.8) * t + r.random() * TAU)
            det = 2 ** (r.uniform(-12, 12) / 1200)
            x += pan(saw(f0 * det * vib, n, r.random()), r.uniform(-0.8, 0.8))
    x /= np.sqrt(len(notes) * voices)
    y = np.zeros_like(x)
    for f, g, bw in VOWELS[vowel]:
        y += g * filt(x, "bp", f, f / bw, order=2)
    return y * env * 2.5
