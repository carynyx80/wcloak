"""The score: 72 s, 120 BPM, 4/4, D minor, 36 bars (bar n starts at (n-1)*2 s).

Arc: dark airy intro -> tension build with riser, arp and glitch stabs ->
hard silence -> sub drone + reversed cymbal -> drop -> variations ->
deceptive resolve -> D major 9 lift -> silence.
"""
from __future__ import annotations

import numpy as np

import inst
from dsp import (BAR, BEAT, N, SR, STEP, Bus, adsr, convolve, duck_env, fade, filt, make_ir,
                 mtof, pingpong, sat, sine, smp, sweep, tvec, white)

# ---------------------------------------------------------------- harmony

CH = {
    "Dm9": [50, 57, 60, 64, 65],
    "Bbmaj7": [46, 53, 57, 62, 65],
    "Gm9": [43, 50, 58, 65, 69],
    "Dm": [50, 57, 62, 64, 65, 69],
    "Bb": [46, 53, 62, 65, 69],
    "F": [53, 60, 64, 65, 69],
    "C": [48, 55, 62, 64, 67],
    "Gm7": [43, 50, 58, 62, 65],
    "A7": [45, 52, 55, 61, 64],
    "Ebmaj7": [51, 55, 58, 62, 67],
    "Asus4": [45, 52, 57, 62, 64],
    "A7b9": [45, 52, 55, 61, 70],
    "Bbmaj7#11": [46, 53, 57, 62, 64],
    "Cmaj7": [48, 55, 59, 64, 67],
    "A": [45, 52, 57, 61, 64],
    "Dmaj9": [50, 57, 61, 64, 66, 69],
}
ROOT = {"D": 38, "Bb": 34, "F": 41, "C": 36, "G": 31, "A": 33, "Eb": 39}
CYCLE = [("Dm", "D"), ("Bb", "Bb"), ("F", "F"), ("C", "C")]

# chord timeline (t0, t1, chord, root)
TL = [(0.0, 10.0, "Dm9", "D"), (10.0, 12.0, "Bbmaj7", "Bb"), (12.0, 14.0, "Gm9", "G"),
      (14.0, 18.0, "Dm", "D"), (18.0, 20.0, "Bb", "Bb"), (20.0, 21.0, "Gm7", "G"), (21.0, 21.75, "A7", "A")]
for k in range(14):  # bars 13..26, 24..52 s
    c, r = CYCLE[k % 4]
    TL.append((24.0 + 2 * k, 26.0 + 2 * k, c, r))
TL += [(52.0, 54.0, "Gm7", "G"), (54.0, 56.0, "Ebmaj7", "Eb"), (56.0, 58.0, "Asus4", "A"),
       (58.0, 60.0, "A7b9", "A"), (60.0, 62.0, "Bbmaj7#11", "Bb"), (62.0, 64.0, "Cmaj7", "C"),
       (64.0, 65.0, "Asus4", "A"), (65.0, 66.0, "A", "A"), (66.0, 72.0, "Dmaj9", "D")]

# 4-bar lead motif, one entry per cycle chord: (16th step, length in steps, midi)
MOTIF = [
    [(0, 3, 74), (3, 3, 77), (6, 2, 81), (8, 6, 79), (14, 2, 77)],  # Dm
    [(0, 3, 77), (3, 3, 74), (6, 2, 77), (8, 8, 76)],  # Bb (E = #11)
    [(0, 3, 72), (3, 3, 77), (6, 2, 81), (8, 6, 79), (14, 2, 81)],  # F
    [(0, 3, 79), (3, 3, 76), (6, 2, 74), (8, 6, 76), (14, 2, 72)],  # C
]


def bar_t(bar):
    return (bar - 1) * BAR


def chord_at(t):
    for t0, t1, c, r in TL:
        if t0 <= t < t1:
            return c, r, t0, t1
    return None


def cycle_index(t):
    return int((t - 24.0) // BAR) % 4


CUT = 21.75  # hard cut to silence; everything placed before it is gated there (tails included)
BUSES = ("drums", "bass", "pads", "lead", "keys", "fx")


class Score:
    def __init__(self):
        # "post" buses hold everything from 22.0 on; "pre" buses everything before the cut,
        # rendered separately so that no reverb or delay tail leaks over the silence.
        self.b = {k: Bus() for k in BUSES}
        self.send = {k: Bus() for k in ("hall", "room", "delay")}
        self.pb = {k: Bus() for k in BUSES}
        self.psend = {k: Bus() for k in ("hall", "room", "delay")}
        self.kicks = []  # (t, vel) of hard kicks, drive the sidechain
        self.cues = []

    def put(self, bus, sig, t, gain=1.0, p=0.0, hall=0.0, room=0.0, delay=0.0):
        pre = t < CUT
        (self.pb if pre else self.b)[bus].add(sig, t, gain, p)
        sends = self.psend if pre else self.send
        for name, amt in (("hall", hall), ("room", room), ("delay", delay)):
            if amt:
                sends[name].add(sig, t, gain * amt, p)

    def cue(self, t, name):
        self.cues.append({"t": round(float(t), 4), "name": name, "stem": "music"})

    # ------------------------------------------------------------ drums
    def kick(self, t, vel=1.0, kind="hard"):
        self.put("drums", inst.kick(vel, kind, seed=smp(t) % 997), t, 0.85, room=0.08 if kind == "hard" else 0.0)
        if kind == "hard":
            self.kicks.append((t, vel))

    def clap(self, t, vel=1.0, hall=0.12):
        self.put("drums", inst.clap(vel, seed=smp(t) % 991), t, 0.55, p=0.0, room=0.35, hall=hall)

    def hat(self, t, vel=1.0, open_=False, p=0.0):
        self.put("drums", inst.hat(vel, open_, seed=smp(t) % 983), t, 0.34 if not open_ else 0.24, p=p, room=0.15)

    def snare(self, t, vel=1.0, pitch=1.0, hall=0.15):
        self.put("drums", inst.snare(vel, pitch, seed=smp(t) % 977), t, 0.5, room=0.3, hall=hall)

    def crash(self, t, vel=1.0, length=2.6):
        self.put("drums", inst.crash(length, vel, seed=smp(t) % 971), t, 0.3, hall=0.25)


def build():
    S = Score()
    put = S.put

    # ================================================================ 0 - 21.75: intro and build
    # low drone: D2 + A2 sines with slow beating + a dark filtered saw
    n = smp(21.75)
    t = tvec(n)
    dr = 0.5 * sine(73.42, n) + 0.35 * sine(73.42 * 1.0035, n) + 0.22 * sine(110.0, n)
    saw_d = filt(inst.saw(73.42 * 0.5 * 1.002, n), "lp", 180, order=2) * 0.5
    lfo = 0.75 + 0.25 * np.sin(2 * np.pi * 0.11 * t)
    drone = (dr + saw_d) * lfo * np.clip(t / 3.0, 0, 1) ** 2
    drone *= 1.0 + 0.6 * np.clip((t - 14.0) / 7.75, 0, 1)  # grows under the riser
    put("bass", fade(drone, 0.01, 0.003), 0.0, 0.22)
    S.cue(0.0, "drone in")

    # airy pads, swell from 2.0
    put("pads", inst.pad_chord(CH["Dm9"], 8.0, attack=3.5, release=1.6, cutoff=900, cutoff_end=2200, voices=5,
                               detune=16, seed=1), 2.0, 0.55, hall=0.45)
    S.cue(2.0, "pad swell Dm9")
    air = inst.pad_chord([72, 76, 77], 8.0, attack=4.0, release=2.0, cutoff=11000, voices=5, detune=30, seed=9,
                         sine_layer=0.0, spread=1.0, hp=2500)
    put("pads", air, 2.0, 0.14, hall=0.6)
    put("pads", inst.pad_chord(CH["Bbmaj7"], 2.0, attack=0.5, release=1.6, cutoff=2200, voices=5, detune=16,
                               seed=2), 10.0, 0.55, hall=0.45)
    S.cue(10.0, "first chord change Bbmaj7")
    put("pads", inst.pad_chord(CH["Gm9"], 2.0, attack=0.5, release=1.2, cutoff=2000, cutoff_end=1400, voices=5,
                               detune=16, seed=3), 12.0, 0.55, hall=0.45)

    # sparse FM piano, foreshadowing the motif
    intro_keys = [(3.5, 69, 0.5), (4.0, 74, 0.7), (4.75, 77, 0.6), (5.5, 81, 0.65), (6.0, 79, 0.7),
                  (7.0, 77, 0.55), (8.0, 76, 0.6), (9.0, 74, 0.55), (10.0, 77, 0.65), (10.75, 74, 0.5),
                  (11.5, 69, 0.5), (12.0, 70, 0.55), (12.75, 74, 0.5), (13.25, 77, 0.5), (13.5, 81, 0.45)]
    for tt, m, v in intro_keys:
        x = inst.fm_note(float(mtof(m)), 0.9, v, decay=1.1, release=0.5, index=1.6, idecay=0.3)
        put("keys", x, tt, 0.32, p=0.25 * np.sin(m), hall=0.55, delay=0.3)
        S.cue(tt, f"piano {m}")

    # heartbeat kick from 8.0, harder through the build
    for k in range(12):  # 8.0 .. 13.5
        S.kick(8.0 + k * BEAT, 0.32 + 0.02 * k, "soft")
    S.cue(8.0, "pulse kick in")
    for k in range(15):  # 14.0 .. 21.0
        tt = 14.0 + k * BEAT
        S.kick(tt, 0.55 + 0.03 * k, "hard")
    # pads through the build
    put("pads", inst.pad_chord(CH["Dm"], 4.0, attack=1.0, release=0.4, cutoff=600, cutoff_end=2400, voices=7,
                               detune=24, seed=4), 14.0, 0.5, hall=0.35)
    put("pads", inst.pad_chord(CH["Bb"], 2.0, attack=0.05, release=0.4, cutoff=2400, cutoff_end=3400, voices=7,
                               detune=24, seed=5), 18.0, 0.5, hall=0.35)
    put("pads", inst.pad_chord(CH["Gm7"], 1.0, attack=0.05, release=0.3, cutoff=3400, cutoff_end=4200,
                               voices=7, detune=24, seed=6), 20.0, 0.5, hall=0.35)
    put("pads", inst.pad_chord(CH["A7"], 0.75, attack=0.03, release=0.1, cutoff=4200, cutoff_end=6000,
                               voices=7, detune=26, seed=7), 21.0, 0.55, hall=0.3)
    # sub bass from 14, root per chord
    for t0, t1, c, r in TL:
        if 14.0 <= t0 < 21.75:
            put("bass", inst.sub_note(float(mtof(ROOT[r])), t1 - t0 - 0.02, 0.7, attack=0.05), t0, 0.55)

    # riser 14.0 -> 21.75 (cut there), noise sweep + pitch rise
    L = 7.75
    nr = smp(L)
    s = np.linspace(0, 1, nr)
    rz = inst.noise_riser(L, 300, 9000, seed=11, q=1.4, power=2.0)
    f = 146.83 * 4.0 ** (s ** 1.6)
    trem = 0.7 + 0.3 * np.sin(2 * np.pi * np.cumsum(2 + 14 * s ** 2) / SR)
    tone = np.zeros((2, nr))
    r_ = np.random.default_rng(12)
    for k, det in enumerate((-12, 0, 12)):
        tone += inst.pan(inst.saw(f * 2 ** (det / 1200), nr, r_.random()), [-0.7, 0, 0.7][k])
    tone = filt(tone, "lp", 3500) * trem * s ** 2.4 * 0.35
    riser = fade(rz * 0.9 + tone, 0.05, 0.002)
    put("fx", riser, 14.0, 0.5, hall=0.25)
    S.cue(14.0, "riser start")

    # 16th arpeggio 16.0 -> 21.75 with opening filter
    pattern = [0, 1, 2, 3, 4, 3, 2, 1]
    k = 0
    tt = 16.0
    while tt < 21.75 - 1e-6:
        c, r, t0, t1 = chord_at(tt)
        notes = sorted(CH[c])[1:] if len(CH[c]) > 4 else CH[c]
        notes = [m + 12 for m in notes]
        m = notes[pattern[k % len(pattern)] % len(notes)]
        prog = (tt - 16.0) / 5.75
        x = inst.pluck(float(mtof(m)), STEP * 0.8, 0.55 + 0.3 * prog, decay=0.12, bright=0.25 + 0.9 * prog,
                       seed=k)
        put("lead", x, tt, 0.42, p=0.45 * np.sin(k * 0.9), delay=0.25, hall=0.2)
        k += 1
        tt = 16.0 + k * STEP
    S.cue(16.0, "arp 16ths in")

    # snare build 18 -> 21.5: 8ths, then 16ths, then 32nds
    tt = 18.0
    while tt < 21.5 - 1e-6:
        prog = (tt - 18.0) / 3.5
        S.snare(tt, 0.25 + 0.65 * prog, pitch=1.0 + 0.5 * prog, hall=0.1)
        tt += BEAT / 2 if tt < 20.0 else (STEP if tt < 21.0 else STEP / 2)

    # glitch stabs at 19, 20, 21, 21.5
    for gt in (19.0, 20.0, 21.0, 21.5):
        c, r, t0, t1 = chord_at(gt)
        notes = [m + 12 for m in CH[c]]
        stab = inst.pad_chord(notes, 0.12, attack=0.002, release=0.08, cutoff=6000, voices=5, detune=30,
                              seed=int(gt * 10))
        stab = sat(stab * 2.5, 1.5)
        g = inst.glitch(stab, seed=int(gt))
        g = g[:, : smp(21.75 - gt)]
        put("fx", fade(g, 0.0005, 0.003), gt, 0.75, hall=0.15)
        S.cue(gt, "glitch stab")
    S.cue(21.75, "hard cut to silence")

    # ================================================================ 22 - 24: sub drone, reversed cymbal
    n = smp(2.0)
    t = tvec(n)
    sd = (sine(36.71, n) * 0.6 + sine(73.42, n) * 0.4) * (0.25 + 0.75 * (t / 2.0) ** 1.5)
    put("bass", fade(sd, 0.02, 0.01), 22.0, 0.75)
    S.cue(22.0, "sub drone")
    rc = inst.reverse(inst.crash(1.9, 1.0, seed=31, decay=0.7))
    rc = fade(rc[:, -smp(1.5):], 0.2, 0.003)
    put("fx", rc, 22.5, 0.9, hall=0.35)
    S.cue(22.5, "reversed cymbal start")
    # reverse-reverb swell of the first lead note, ending exactly at 24.0
    hall_ir = make_ir(3.0, 2.6, seed=41)
    seed_note = np.zeros((2, smp(3.2)))
    ln = inst.lead_note(float(mtof(74)), 0.3, 1.0, seed=3)
    seed_note[:, : ln.shape[1]] += ln
    rv = convolve(seed_note, hall_ir)
    rv = inst.reverse(rv)[:, -smp(1.5):]
    put("fx", fade(rv * np.linspace(0, 1, rv.shape[1]) ** 2, 0.1, 0.004), 22.5, 0.5)

    # ================================================================ 24 - 72
    S.cue(24.0, "DROP")
    put("fx", inst.impact(1.0, seed=51), 24.0, 0.65, hall=0.2)
    S.crash(24.0, 1.0)

    def bar_drums(bar, mode):
        b0 = bar_t(bar)
        for beat in range(4):
            tb = b0 + beat * BEAT
            if mode in ("full", "thin", "tense"):
                S.kick(tb, 1.0)
            elif mode == "half" and beat in (0, 2):
                S.kick(tb, 0.95)
            if mode in ("full", "tense") and beat in (1, 3):
                S.clap(tb, 1.0 if mode == "full" else 0.8)
            if mode == "half" and beat == 2:
                S.clap(tb, 0.7, hall=0.35)
            # hats
            if mode in ("full", "tense"):
                for s16, v in zip(range(4), (0.35, 0.18, 0.0, 0.22)):
                    if v:
                        S.hat(tb + s16 * STEP, v * (1.2 if mode == "tense" else 1.0), p=0.15)
                S.hat(tb + 2 * STEP, 0.55, open_=True, p=-0.1)
            elif mode == "thin":
                S.hat(tb + 2 * STEP, 0.4, open_=True, p=-0.1)
                S.hat(tb + 3 * STEP, 0.18, p=0.2)
            elif mode == "half":
                for s16 in range(4):
                    S.hat(tb + s16 * STEP, (0.12, 0.08, 0.16, 0.08)[s16], p=0.3)

    # 24-34 full drop (bars 13-17)
    for bar in range(13, 18):
        bar_drums(bar, "full")
    # fill into bar 17: snare 16ths 31.5 - 32
    for k in range(4):
        S.snare(31.5 + k * STEP, 0.5 + 0.15 * k, 1.0 + 0.1 * k)
    S.crash(32.0, 0.7)
    # tom fill 33.5 - 34
    for k, f in enumerate((147.0, 110.0, 87.3, 73.4)):
        put("drums", inst.tom(f, 0.9), 33.5 + k * STEP, 0.5, p=0.4 - 0.27 * k, room=0.25)
    # 34-44 thinner (bars 18-22), no clap
    for bar in range(18, 23):
        bar_drums(bar, "thin")
    for k in range(4):
        S.snare(43.5 + k * STEP, 0.35 + 0.12 * k, 1.1, hall=0.25)
    S.crash(34.0, 0.5)
    # small fills every 4 bars inside the thin section and the tension section
    for k in range(3):
        S.snare(39.625 + k * STEP, 0.3 + 0.12 * k, 1.15, hall=0.2)
    for k, f in enumerate((196.0, 147.0, 110.0, 98.0)):
        put("drums", inst.tom(f, 0.7), 55.5 + k * STEP, 0.45, p=-0.4 + 0.27 * k, room=0.25)
    # 44-52 half time (bars 23-26), drums drop out 49-50 for the glass break
    S.crash(44.0, 0.55)
    for bar in range(23, 27):
        bar_drums(bar, "half")
    # remove drum hits inside 49.0-50.0 by masking the drum bus there afterwards
    # reverse snare into 50
    rs = inst.reverse(convolve(np.pad(inst.snare(1.0, 1.0, 7)[None, :].repeat(2, 0), ((0, 0), (0, smp(1.2)))),
                               make_ir(1.2, 0.9, 43)))
    rs = rs[:, -smp(0.75):]
    # 52-58 tense (bars 27-29)
    for bar in range(27, 30):
        bar_drums(bar, "tense")
    for k in range(8):  # extra snare 8ths over 56-58
        S.snare(56.0 + k * 0.25, 0.2 + 0.05 * k, 1.0 + 0.04 * k, hall=0.1)
    # 58-60: kick on the stamp, build
    S.kick(58.0, 1.0)
    S.crash(58.0, 0.6)
    S.kick(59.0, 0.9)
    tt = 58.5
    k = 0
    while tt < 60.0 - 1e-6:
        prog = (tt - 58.5) / 1.5
        S.snare(tt, 0.25 + 0.6 * prog, 1.0 + 0.4 * prog, hall=0.15)
        k += 1
        tt = 58.5 + k * STEP * (1 if tt < 59.5 else 0.5)
    put("fx", inst.noise_riser(2.0, 500, 7000, seed=61, power=2.5), 58.0, 0.35, hall=0.3)
    # 60-66: resolve, kick on beat one, fading
    for k, tt in enumerate((60.0, 62.0, 64.0)):
        S.kick(tt, 0.85 - 0.15 * k)
        for e in range(16):
            S.hat(tt + e * STEP, (0.16, 0.07, 0.12, 0.07)[e % 4] * (1 - k * 0.25), p=0.3)
    S.crash(60.0, 0.45)
    # 66: final lift
    put("fx", inst.impact(0.55, seed=66), 66.0, 0.45, hall=0.4)
    rc2 = inst.reverse(inst.crash(1.6, 0.7, seed=65, decay=0.6))[:, -smp(1.5):]
    put("fx", fade(rc2, 0.3, 0.003), 64.5, 0.6, hall=0.3)
    S.crash(66.0, 0.5, length=4.0)

    # ---------------------------------------------------------------- drop bass, pads, lead
    for t0, t1, c, r in TL:
        if t0 < 24.0:
            continue
        dur = t1 - t0
        root = float(mtof(ROOT[r]))
        section = "drop" if t0 < 34 else "thin" if t0 < 44 else "half" if t0 < 52 else "tense" if t0 < 60 else \
            "resolve" if t0 < 66 else "end"
        # sub bass
        if section == "end":
            put("bass", inst.sub_note(root, 4.6, 0.8, attack=0.08, release=1.2), t0, 0.6)
        else:
            sv = {"drop": 1.0, "thin": 0.9, "half": 0.9, "tense": 1.0, "resolve": 0.75}[section]
            put("bass", inst.sub_note(root, dur - 0.015, sv), t0, 0.62)
        # mid bass: offbeat 8ths for drive
        if section in ("drop", "thin", "tense"):
            for e in range(int(dur / 0.25)):
                if e % 2 == 1:
                    tt = t0 + e * 0.25
                    put("bass", inst.midbass(root * 2, 0.2, 0.9 if section != "thin" else 0.7, seed=e), tt, 0.3)
        # pads
        seed = int(t0 * 7)
        if section in ("drop", "tense", "end") or (section == "thin" and t0 >= 40.0):
            # air layer: top voices an octave up, high-passed, very wide
            top = [m + 12 for m in sorted(CH[c])[-3:]]
            air = inst.pad_chord(top, dur if section != "end" else 4.2, attack=0.03 if section != "end" else 0.4,
                                 release=0.4 if section != "end" else 1.3, cutoff=12000, voices=5, detune=32,
                                 seed=seed + 1, sine_layer=0.0, spread=1.0, hp=2200)
            put("pads", air, t0, {"drop": 0.35, "tense": 0.28, "end": 0.3, "thin": 0.18}[section], hall=0.3)
        if section == "drop":
            x = inst.pad_chord(CH[c], dur, attack=0.02, release=0.35, cutoff=5500, voices=7, detune=24, seed=seed)
            put("pads", x, t0, 0.55, hall=0.25)
        elif section == "thin":
            p = (t0 - 34.0) / 10.0
            x = inst.pad_chord(CH[c], dur, attack=0.05, release=0.4, cutoff=1200 + 3600 * p,
                               cutoff_end=1200 + 3600 * (p + 0.2), voices=7, detune=22, seed=seed)
            put("pads", x, t0, 0.5, hall=0.3)
        elif section == "half":
            x = inst.pad_chord(CH[c], dur, attack=1.2, release=0.8, cutoff=1800, cutoff_end=4800, voices=7,
                               detune=20, seed=seed)
            put("pads", x, t0, 0.6, hall=0.5)
        elif section == "tense":
            p = (t0 - 52.0) / 8.0
            x = inst.pad_chord(CH[c], dur, attack=0.03, release=0.3, cutoff=1000 + 5000 * p,
                               cutoff_end=1000 + 5000 * (p + 0.25), voices=7, detune=26, seed=seed)
            put("pads", x, t0, 0.5, hall=0.3)
        elif section == "resolve":
            x = inst.pad_chord(CH[c], dur, attack=0.5, release=0.8, cutoff=2600, cutoff_end=5200, voices=7,
                               detune=18, seed=seed)
            put("pads", x, t0, 0.55, hall=0.55)
            top = [m + 12 for m in sorted(CH[c])[-3:]]
            air = inst.pad_chord(top, dur, attack=0.6, release=0.8, cutoff=12000, voices=5, detune=30,
                                 seed=seed + 1, sine_layer=0.0, spread=1.0, hp=2200)
            put("pads", air, t0, 0.2, hall=0.5)
        else:  # Dmaj9 lift
            x = inst.pad_chord(CH[c] + [76, 81], 4.2, attack=0.25, release=1.3, cutoff=6000, cutoff_end=1500,
                               voices=7, detune=20, seed=seed)
            put("pads", x, t0, 0.6, hall=0.7)
    S.cue(66.0, "final chord Dmaj9")
    # choir 'aah' on the lift, and an 'oo' under the half-time swell
    put("pads", inst.choir([62, 66, 69, 73, 76], 4.0, "a", attack=0.9, release=1.6, seed=661), 66.0, 0.5, hall=0.7)
    for k, (t0_, c_) in enumerate(((44.0, "F"), (46.0, "C"), (48.0, "Dm"), (50.0, "Bb"))):
        put("pads", inst.choir(sorted(CH[c_])[-3:], 1.7, "o", attack=0.8, release=0.6, seed=440 + k), t0_, 0.3,
            hall=0.6)

    # lead motif, 24 - 34 (bars 13-17), with an octave-up pluck double
    for bar in range(13, 18):
        b0 = bar_t(bar)
        ci = cycle_index(b0)
        for st, ln, m in MOTIF[ci]:
            tt = b0 + st * STEP
            d = ln * STEP * 0.92
            put("lead", inst.lead_note(float(mtof(m)), d, 0.9, seed=st + bar * 16), tt, 0.38, hall=0.3,
                delay=0.22)
            put("lead", inst.pluck(float(mtof(m + 12)), d * 0.5, 0.5, decay=0.15, bright=0.8, seed=st), tt,
                0.16, p=0.3, delay=0.3, hall=0.2)
    S.cue(24.0, "lead motif")
    # 34 - 44: motif as an FM pluck an octave down (thinner)
    for bar in range(18, 23):
        b0 = bar_t(bar)
        ci = cycle_index(b0)
        for st, ln, m in MOTIF[ci]:
            tt = b0 + st * STEP
            put("keys", inst.fm_note(float(mtof(m - 12)), ln * STEP, 0.7, decay=0.5, release=0.2, index=2.2,
                                     idecay=0.12), tt, 0.4, p=-0.15, delay=0.35, hall=0.3)
    # 44 - 52: bells play the long notes of the motif, high and sparse
    for bar in range(23, 27):
        b0 = bar_t(bar)
        ci = cycle_index(b0)
        for st, ln, m in MOTIF[ci]:
            if ln >= 6 or st == 0:
                tt = b0 + st * STEP
                if 49.0 <= tt < 50.0:
                    continue
                put("keys", inst.fm_note(float(mtof(m + 12)), 0.8, 0.5, decay=1.4, release=0.6, ratio=1.0,
                                         index=1.2, ratio2=3.5, index2=0.9, idecay2=0.2), tt, 0.3,
                    p=0.3 * np.sin(st + bar), hall=0.6, delay=0.4)
    # 52 - 60: 16th arpeggio over the tension chords
    k = 0
    tt = 52.0
    while tt < 60.0 - 1e-6:
        c, r, t0, t1 = chord_at(tt)
        notes = [m + 12 for m in sorted(CH[c])[1:]]
        m = notes[pattern[k % len(pattern)] % len(notes)]
        prog = (tt - 52.0) / 8.0
        put("lead", inst.pluck(float(mtof(m)), STEP * 0.8, 0.5 + 0.35 * prog, decay=0.12, bright=0.3 + 0.8 * prog,
                               seed=k + 500), tt, 0.4, p=0.45 * np.sin(k * 0.9), delay=0.25, hall=0.2)
        k += 1
        tt = 52.0 + k * STEP
    # 60 - 66: resolve melody on soft FM keys, landing on F#5 at 66
    mel = [(60.0, 74, 0.75), (60.75, 77, 0.25), (61.0, 76, 1.0), (64.0, 76, 0.5), (64.5, 74, 0.5),
           (65.0, 73, 0.5), (65.5, 76, 0.5), (66.0, 78, 2.5)]
    for tt, m, d in mel:
        put("keys", inst.fm_note(float(mtof(m)), d, 0.65, decay=1.6 if d > 1 else 0.9, release=0.6, index=1.5,
                                 idecay=0.35), tt, 0.42, hall=0.55, delay=0.3)
    # 66: bell arpeggio over Dmaj9
    for k, m in enumerate((74, 78, 81, 85, 88, 90)):
        put("keys", inst.fm_note(float(mtof(m)), 1.0, 0.45 - 0.04 * k, decay=1.6, release=0.8, ratio=1.0, index=1.0,
                                 ratio2=3.5, index2=0.8, idecay2=0.3), 66.0 + 0.125 * k + 0.25, 0.28,
            p=-0.5 + 0.2 * k, hall=0.7, delay=0.35)

    # ---------------------------------------------------------------- post: masks and sidechain
    drums = S.b["drums"].x
    a, b = smp(49.0), smp(50.0)
    # let the 49.0 hit itself ring 40 ms, then gate drums for the shatter
    g = np.ones(N)
    g[a + smp(0.03):b] = 0.0
    g[a:a + smp(0.03)] = np.linspace(1, 0, smp(0.03))
    drums *= g
    S.b["fx"].add(rs, 49.25, 0.45)
    S.cue(49.0, "drums drop out (glass)")

    kt = [k for k, v in S.kicks if k >= 24.0]
    duck = duck_env(kt, depth=0.65, release=0.22)
    duck_light = duck_env(kt, depth=0.3, release=0.18)
    S.b["pads"].x *= duck
    S.b["bass"].x *= np.where(np.arange(N) >= smp(24.0), duck, 1.0)
    S.b["lead"].x *= duck_light
    S.send["hall"].x *= duck_light
    return S


GAINS = {"drums": 1.0, "bass": 0.36, "pads": 0.8, "lead": 1.6, "keys": 0.9, "fx": 0.9}
IRS = {}


def _irs():
    if not IRS:
        IRS["hall"] = make_ir(3.4, 2.7, seed=101, predelay=0.025)
        IRS["room"] = make_ir(0.9, 0.45, seed=102, predelay=0.004, hi_mult=0.6)
        IRS["dly"] = make_ir(2.0, 1.6, seed=103)
    return IRS


def _render_set(b, send):
    ir = _irs()
    hall = convolve(send["hall"].x, ir["hall"])
    room = convolve(send["room"].x, ir["room"])
    dly = pingpong(send["delay"].x, 0.375, fb=0.38, lp=3800)
    dly += 0.3 * convolve(dly, ir["dly"])
    stems = {k: b[k].x * g for k, g in GAINS.items()}
    stems["hall"] = 0.42 * hall
    stems["room"] = 0.3 * room
    stems["delay"] = 0.32 * dly
    return stems


def cut_mask(n=N, ramp=0.002):
    """1 before the cut, raised-cosine to 0 exactly at CUT, 0 after."""
    g = np.zeros(n)
    a, b = smp(CUT - ramp), smp(CUT)
    g[:a] = 1.0
    g[a:b] = 0.5 + 0.5 * np.cos(np.pi * np.arange(b - a) / (b - a))
    return g


# section level automation (time s, dB): quiet intimate intro, rising build,
# hushed pre-drop, the drop as the loudest moment, gentle steps down after
AUTOMATION = [(0.0, -10.0), (6.0, -10.0), (8.0, -10.0), (14.0, -9.0), (21.75, -3.5), (21.76, -9.0),
              (23.99, -9.0), (24.0, 0.0), (33.9, 0.0), (34.0, -1.5), (43.9, -1.5), (44.0, -2.5),
              (51.9, -2.5), (52.0, -1.5), (59.9, -0.5), (60.0, -3.0), (66.0, -2.0), (72.0, -2.0)]


def automation(n=N):
    ts, vs = zip(*AUTOMATION)
    curve = np.interp(np.arange(n) / SR, ts, vs)
    # smooth the steps slightly (5 ms) so level changes never click
    k = smp(0.005)
    curve = np.convolve(np.pad(curve, (k, k), mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), mode="valid")
    return 10 ** (curve / 20)


def render(S):
    """Sends -> returns, sum the buses. Returns (stereo music, per-bus stems)."""
    post = _render_set(S.b, S.send)
    pre = _render_set(S.pb, S.psend)
    m = cut_mask()
    a = automation()
    stems = {k: (post[k] + pre[k] * m) * a for k in post}
    mix = sum(stems.values())
    return mix, stems
