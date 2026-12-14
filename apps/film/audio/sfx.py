"""Sound effects, placed sample accurately on the storyboard timeline.

They follow the site's synthesised palette (docs/SPEC.md section 14.3):
wind-in-fabric bed, cloth "draw" swish, burn, tick, verified chime, alarm thump.
Pitched effects are tuned to D minor.
"""
from __future__ import annotations

import numpy as np

import inst
from dsp import (N, SR, TAU, Bus, convolve, fade, filt, make_ir, mtof, pan, perc, pink, rng, sat, sine,
                 smp, sweep, tvec, white)


CUT = 21.75


class FX:
    def __init__(self):
        self.sets = {k: (Bus(), Bus(), Bus()) for k in ("pre", "post")}  # dry, hall, room
        self.cues = []

    def put(self, sig, t, gain=1.0, p=0.0, hall=0.0, room=0.0):
        dry, h, r = self.sets["pre" if t < CUT else "post"]
        dry.add(sig, t, gain, p)
        if hall:
            h.add(sig, t, gain * hall, p)
        if room:
            r.add(sig, t, gain * room, p)

    def cue(self, t, name):
        self.cues.append({"t": round(float(t), 4), "name": name, "stem": "sfx"})


# ---------------------------------------------------------------- generators


def tick(seed, pitch=1.0, bright=1.0, length=0.03):
    """~6 ms click: HP noise burst + tiny sine blip (site 'tick')."""
    n = smp(length)
    t = tvec(n)
    r = rng(seed)
    nz = filt(r.standard_normal(n), "hp", 2000 * bright) * np.exp(-t / 0.0012)
    blip = np.sin(TAU * 3200 * pitch * t) * np.exp(-t / 0.0022) * 0.6
    body = np.sin(TAU * 900 * pitch * t) * np.exp(-t / 0.004) * 0.25
    return fade(nz * 0.7 + blip + body, 0.0002, 0.004)


def tock(f, seed=0, decay=0.035):
    """Pitched woody tick: short FM blip + click."""
    n = smp(decay * 6)
    t = tvec(n)
    m = 1.5 * np.exp(-t / 0.01) * np.sin(TAU * f * 2.0 * t)
    x = np.sin(TAU * f * t + m) * perc(n, 0.0005, decay)
    x += tick(seed, f / 2400, 1.0, n / SR) * 0.4
    return fade(x, 0, 0.004)


def cloth(length=1.0, seed=0, f0=400.0, f1=3000.0, sweep_t=0.7, sub=98.0):
    """Site 'draw': pink noise through a band-pass sweeping f0 -> f1 over
    sweep_t, amplitude envelope, plus a low sine swell. Stereo noise."""
    n = smp(length)
    t = tvec(n)
    nz = pink(n, seed, 2)
    fc = f0 * (f1 / f0) ** np.clip(t / sweep_t, 0, 1)
    x = sweep(nz, "bp", fc, 1.1)
    env = np.where(t < 0.18, np.sin(0.5 * np.pi * t / 0.18), np.exp(-(t - 0.18) / 0.2))
    x = x * env * 3.0
    s = np.sin(TAU * sub * t) * np.where(t < 0.35, np.sin(0.5 * np.pi * t / 0.35), np.exp(-(t - 0.35) / 0.18)) * 0.35
    return fade(x + s, 0.002, 0.05)


def whoosh(seed=0, pre=0.45, post=0.7):
    n = smp(pre + post)
    t = tvec(n) - pre
    nz = pink(n, seed, 2)
    fc = np.where(t < 0, 400 * (2600 / 400) ** ((t + pre) / pre), 2600 * (900 / 2600) ** np.clip(t / post, 0, 1))
    x = sweep(nz, "bp", fc, 1.6)
    env = np.where(t < 0, ((t + pre) / pre) ** 3, np.exp(-t / 0.16))
    x = x * env * 3.5
    # stereo motion left -> right
    p = np.clip((t + pre) / (pre + post), 0, 1) * 1.2 - 0.6
    th = (p + 1) * np.pi / 4
    m = 0.5 * (x[0] + x[1])
    x = np.vstack([m * np.cos(th), m * np.sin(th)]) * np.sqrt(2) * 0.7 + x * 0.3
    return fade(x, 0.01, 0.05)


def bell(f, length=1.6, vel=1.0, attack=0.008, decay=0.7, index=0.8, ratio=1.0):
    n = smp(length)
    t = tvec(n)
    m = index * np.exp(-t / 0.4) * np.sin(TAU * f * ratio * t)
    x = np.sin(TAU * f * t + m) + 0.18 * np.sin(TAU * f * 2.76 * t) * np.exp(-t / 0.25)
    e = np.exp(-t / decay)
    a = smp(attack)
    e[:a] *= np.sin(0.5 * np.pi * np.arange(a) / a)
    return fade(x * e * vel, 0, 0.05)


def lock_click(seed, pitch=1.0):
    """Latch click + metallic resonances + low thunk, then the bolt 22 ms later."""
    n = smp(0.25)
    t = tvec(n)
    r = rng(seed)
    out = np.zeros(n)
    for k, (d, g, pt) in enumerate(((0.0, 0.6, 1.0), (0.022, 1.0, 0.82))):
        i = smp(d)
        m = n - i
        tt = tvec(m)
        cl = filt(r.standard_normal(m), "hp", 2500) * np.exp(-tt / 0.0015)
        res = sum(np.sin(TAU * f * pitch * pt * tt) * np.exp(-tt / dd) * a
                  for f, dd, a in ((2140, 0.03, 0.5), (3410, 0.02, 0.35), (5230, 0.012, 0.25)))
        th = np.sin(TAU * 150 * pt * tt) * np.exp(-tt / 0.02) * 0.8
        out[i:] += g * (cl + res + th)
    return fade(out, 0, 0.01)


def burn(seed=0):
    """Site 'burn': 30 ms noise click through a 2 kHz high-pass + sine
    660 -> 330 Hz (E5 -> E4) with 160 ms decay, plus ember crackle and a soft
    low whoomp."""
    n = smp(0.9)
    t = tvec(n)
    r = rng(seed)
    click = filt(r.standard_normal(n), "hp", 2000) * np.where(t < 0.03, 1 - t / 0.03, 0) ** 2
    f = 660 * 0.5 ** np.clip(t / 0.16, 0, 1)
    tone = np.sin(TAU * np.cumsum(f) / SR) * np.exp(-t / 0.16) * 0.8
    cr = np.zeros(n)
    for _ in range(45):
        i = int(r.uniform(0.01, 0.45) ** 1.6 / 0.45 ** 0.6 * SR)
        if i < n - 200:
            cr[i] += r.uniform(-1, 1) * np.exp(-i / SR / 0.25)
    cr = filt(cr, "bp", 3000, 0.8) * 3.0
    wh = filt(r.standard_normal(n), "lp", 500) * np.sin(np.pi * np.clip(t / 0.35, 0, 1)) * 0.25
    return fade(click * 0.4 + tone + cr + wh, 0, 0.05)


def glass(seed=0):
    """Shatter: impact thud + bright crack + many inharmonic shards scattered
    over ~0.8 s with decaying density + late tinkles. Stereo."""
    length = 2.2
    n = smp(length)
    t = tvec(n)
    r = rng(seed)
    x = np.zeros((2, n))
    thud = sine(90 * (1 + np.exp(-t / 0.02)), n) * perc(n, 0.001, 0.08) * 0.8
    crack = filt(r.standard_normal(n), "hp", 3000) * perc(n, 0.0003, 0.02) * 0.8
    x += np.vstack([thud + crack, thud + crack])
    for k in range(140):
        d = r.exponential(0.12) if k < 110 else r.uniform(0.2, 1.1)
        i = smp(d)
        if i >= n - smp(0.3):
            continue
        L = smp(r.uniform(0.04, 0.3))
        tt = tvec(L)
        f = r.uniform(2200, 9500)
        sh = sum(np.sin(TAU * f * q * tt + r.random() * TAU) * a for q, a in ((1.0, 1.0), (1.47, 0.5), (2.09, 0.3)))
        sh *= np.exp(-tt / r.uniform(0.01, 0.07)) * r.uniform(0.15, 0.5) * np.exp(-d / 0.6)
        sh = fade(sh, 0.0003, 0.005)
        x[:, i:i + L] += pan(sh, r.uniform(-0.85, 0.85))
    x += filt(white(n, seed + 1, 2), "hp", 5000) * perc(n, 0.001, 0.15) * 0.25
    return fade(x, 0, 0.2)


def stamp(seed=0):
    n = smp(0.7)
    t = tvec(n)
    r = rng(seed)
    f = 55 + 110 * np.exp(-t / 0.025)
    low = sine(f, n) * perc(n, 0.001, 0.18)
    knock = filt(r.standard_normal(n), "bp", 300, 3) * perc(n, 0.0005, 0.04) * 3.0
    ring = np.sin(TAU * 880 * t) * np.exp(-t / 0.03) * 0.2
    slap = filt(r.standard_normal(n), "hp", 1500) * perc(n, 0.0003, 0.025) * 0.9
    return fade(sat((low + knock + ring + slap) * 1.6, 1.3), 0, 0.05)


def alarm_thump(seed=0):
    """Site 'alarm' thump, tuned to D2 (73.4 Hz, near the site's 70 Hz)."""
    n = smp(0.45)
    t = tvec(n)
    f = 73.42 * (1 + 0.5 * np.exp(-t / 0.03))
    x = sine(f, n) * perc(n, 0.004, 0.16)
    x += 0.35 * np.sin(TAU * 220 * t) * perc(n, 0.004, 0.05)
    return fade(sat(x * 1.3, 1.2), 0, 0.05)


def clock_tick(seed, tock_=False):
    n = smp(0.05)
    t = tvec(n)
    r = rng(seed)
    f = 1800 if tock_ else 2400
    cl = filt(r.standard_normal(n), "hp", 3000) * np.exp(-t / 0.0009)
    ring = filt(r.standard_normal(n), "bp", f, 12) * np.exp(-t / 0.012) * 4
    return fade(cl + ring + np.sin(TAU * f * t) * np.exp(-t / 0.006) * 0.4, 0, 0.005)


def shimmer(length, seed=0, density=60):
    """Data scatter: sine grains on high D minor pentatonic notes."""
    n = smp(length)
    r = rng(seed)
    x = np.zeros((2, n))
    notes = [86, 89, 91, 93, 96, 98, 101]
    for k in range(density):
        d = length * r.random() ** 1.3
        L = smp(r.uniform(0.03, 0.12))
        i = smp(d)
        if i + L >= n:
            continue
        f = float(mtof(notes[r.integers(len(notes))]))
        tt = tvec(L)
        g = np.sin(TAU * f * tt) + 0.2 * np.sin(TAU * f * 2 * tt)
        g *= np.hanning(L) * r.uniform(0.05, 0.22)
        x[:, i:i + L] += pan(g, r.uniform(-0.9, 0.9))
    t = tvec(n)
    sz = filt(white(n, seed + 1, 2), "hp", 7000) * np.sin(np.pi * t / length) ** 2 * 0.035
    return fade(x + sz, 0.01, 0.1)


def room_tone(length, seed=0):
    """Wind in fabric: 49/49.3 Hz sines + pink noise through a low-pass whose
    cutoff drifts 300-900 Hz (0.05 Hz LFO)."""
    n = smp(length)
    t = tvec(n)
    nz = pink(n, seed, 2)
    fc = 600 + 300 * np.sin(TAU * 0.05 * t - np.pi / 2)
    x = sweep(nz, "lp", fc, 0.4, block=256) * 1.4
    s = 0.5 * (np.sin(TAU * 49 * t) + np.sin(TAU * 49.3 * t)) * 0.15
    return x + np.vstack([s, s])


# ---------------------------------------------------------------- placement


def forward_steps():
    """8 forward steps 44.5 -> 47.5, evenly spaced then snapped to the 16th grid."""
    return [round((44.5 + k * 3.0 / 7.0) * 8) / 8 for k in range(8)]


def clock_times():
    ts, tt, dt = [], 55.0, 0.25
    while tt < 57.0 - 1e-9:
        ts.append(round(tt, 5))
        tt += dt
        dt = max(dt * 0.9, 0.055)
    return ts


def build():
    F = FX()
    put = F.put
    r = rng(7)

    # room tone: 0 -> 21.75 (cut with everything), back softly for the outro
    rt = room_tone(21.75, seed=1)
    rt = fade(rt * np.clip(tvec(rt.shape[1]) / 0.6, 0, 1), 0, 0.003)
    put(rt, 0.0, 0.10)
    F.cue(0.0, "room tone")
    rt2 = room_tone(6.0, seed=2)
    rt2 *= np.sin(np.pi * np.clip(tvec(rt2.shape[1]) / 6.0, 0, 1)) ** 2
    put(rt2, 65.8, 0.06)

    # key ticks: ~40 between 0.3 and 3.0
    base = np.linspace(0.3, 3.0, 40)
    jit = r.uniform(-0.22, 0.22, 40) * (2.7 / 39)
    jit[0] = jit[-1] = 0.0
    for k, tt in enumerate(np.sort(base + jit)):
        x = tick(100 + k, pitch=1 + r.uniform(-0.05, 0.05))
        put(x, tt, r.uniform(0.055, 0.095), p=r.uniform(-0.25, 0.25), room=0.3)
    F.cue(0.3, "key ticks (40) 0.3-3.0")

    put(whoosh(seed=3), 7.0 - 0.45, 0.45, hall=0.25)
    F.cue(7.0, "whoosh (send) peak")
    put(shimmer(1.5, seed=4, density=80), 8.0, 0.35, hall=0.5)
    F.cue(8.0, "data scatter shimmer 8.0-9.5")

    # 23.0: soft glass swell for the logo / moon seam
    n = smp(1.0)
    tt_ = tvec(n)
    sw = sum(np.sin(TAU * float(mtof(m)) * tt_) for m in (86, 93, 98)) / 3
    sw *= np.clip(tt_ / 0.6, 0, 1) ** 2 * np.where(tt_ > 0.6, np.exp(-(tt_ - 0.6) / 0.12), 1)
    sw = fade(sw, 0.01, 0.05) + filt(white(n, 9), "hp", 8000) * np.clip(tt_ / 0.9, 0, 1) ** 3 * 0.05
    put(sw, 23.0, 0.12, hall=0.6)
    F.cue(23.0, "logo shimmer")

    # counter ticks on 16ths 24.5 -> 28.5, pitch climbs with the count
    for k in range(33):
        tt = 24.5 + k * 0.125
        x = tick(200 + k, pitch=1.0 + 0.35 * k / 32, bright=1.2)
        put(x, tt, 0.11 + 0.04 * (k % 4 == 0), p=0.1 * np.sin(k), room=0.2)
    F.cue(24.5, "counter ticks 16ths 24.5-28.5")

    put(cloth(1.1, seed=5), 30.0, 0.45, hall=0.3)
    F.cue(30.0, "cloth swish (veil sweep)")

    put(lock_click(11, 1.0), 37.5, 0.18, p=-0.45, room=0.4)
    F.cue(37.5, "lock click 1 (left)")
    put(lock_click(12, 1.06), 38.0, 0.18, p=0.45, room=0.4)
    F.cue(38.0, "lock click 2 (right)")
    # unlock chord 38.5, C major add9 bells strummed + low swell
    for k, m in enumerate((60, 67, 72, 76, 79, 86)):
        put(bell(float(mtof(m)), 2.2, 0.5 - 0.04 * k, decay=0.9), 38.5 + 0.018 * k, 0.32, p=-0.5 + 0.2 * k, hall=0.5)
    n = smp(1.6)
    sw = np.sin(TAU * 130.81 * tvec(n)) * np.sin(np.pi * tvec(n) / 1.6) ** 2
    put(sw, 38.5, 0.12, hall=0.3)
    F.cue(38.5, "unlock chord (C add9)")

    put(burn(13), 41.0, 0.36, hall=0.35)
    F.cue(41.0, "burn")

    for k, tt in enumerate(forward_steps()):
        m = (86, 88, 89, 91, 93, 96, 98, 100)[k]
        put(tock(float(mtof(m)), seed=300 + k), tt, 0.2, p=-0.6 + 1.2 * k / 7, hall=0.2)
        F.cue(tt, f"forward step {k + 1}")

    put(glass(21), 49.0, 0.14, hall=0.35)
    F.cue(49.0, "glass break")

    for k, tt in enumerate(clock_times()):
        put(clock_tick(400 + k, k % 2 == 1), tt, 0.1 + 0.06 * k / 16, p=0.12 * (1 if k % 2 else -1), room=0.25)
    F.cue(55.0, f"clock ticks accelerating ({len(clock_times())}) 55.0-57.0")

    put(alarm_thump(1), 57.5, 0.42)
    put(alarm_thump(2), 57.75, 0.42)
    F.cue(57.5, "alarm thump x2 (57.5, 57.75)")
    put(stamp(31), 58.0, 0.5, room=0.4, hall=0.1)
    F.cue(58.0, "cancel stamp")

    rows = np.linspace(60.5, 62.4, 28)
    for k, tt in enumerate(rows):
        put(tick(500 + k, pitch=1.15 + 0.25 * k / 27, bright=1.3), tt, 0.14, p=0.15 * np.sin(k), room=0.2)
    F.cue(60.5, "proof row ticks (28) 60.5-62.4")

    put(bell(659.26, 2.0, 0.8, attack=0.01, decay=0.8), 62.5, 0.32, p=-0.1, hall=0.55)
    put(bell(987.77, 2.4, 0.8, attack=0.01, decay=1.0), 62.75, 0.30, p=0.1, hall=0.55)
    F.cue(62.5, "verified chime E5 -> B5 (62.5, 62.75)")

    put(cloth(1.1, seed=6), 70.5, 0.4, hall=0.3)
    F.cue(70.5, "last cloth swish")

    hir = make_ir(2.8, 2.2, seed=201, predelay=0.02)
    rir = make_ir(0.7, 0.35, seed=202, predelay=0.003)
    out = {}
    for k, (dry, h, rm) in F.sets.items():
        out[k] = dry.x + 0.45 * convolve(h.x, hir) + 0.35 * convolve(rm.x, rir)
    g = np.zeros(N)
    a, b = smp(CUT - 0.002), smp(CUT)
    g[:a] = 1.0
    g[a:b] = 0.5 + 0.5 * np.cos(np.pi * np.arange(b - a) / (b - a))
    return out["post"] + out["pre"] * g, F.cues
