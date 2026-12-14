# Qcloak film: soundtrack generator

Everything here is synthesised in code (numpy + scipy). There are no samples
and no external services. All randomness uses fixed seeds, so a render is
deterministic.

## Regenerate

```sh
pip install numpy scipy            # matplotlib too, for the QC plots
python3 apps/film/audio/build.py   # about 45 s, writes out/
python3 apps/film/audio/qc.py      # optional checks + spectrograms in out/qc/
ffmpeg -i apps/film/audio/out/mix.wav -af ebur128=peak=true -f null -
```

Outputs in `out/` (48 kHz, 24-bit PCM stereo, exactly 3,456,000 samples = 72.000 s):

| file | contents |
|---|---|
| `mix.wav` | music + sfx, mastered: integrated −14 LUFS, true peak ≤ −1 dBTP |
| `music.wav` | score stem (same gain as the mix, own limiter) |
| `sfx.wav` | effects stem (same gain as the mix, own limiter) |
| `cues.json` | every timed cue (seconds, name, stem) |

Timing contract: `docs/film/storyboard.md` (120 BPM, 4/4, D minor, 36 bars).

## Code

| file | role |
|---|---|
| `dsp.py` | toolkit: polyBLEP saw/square, sine, white/pink noise, ADSR and percussive envelopes, RBJ biquads (static and swept), pan/width/M-S, saturation, bitcrush, synthetic stereo reverb IRs + FFT convolution, ping-pong delay, sidechain duck curves, RMS compressor, true-peak look-ahead limiter, BS.1770 loudness, atomic WAV writer |
| `inst.py` | instruments: supersaw, pad chords, two-operator FM keys/bells, lead, pluck, sub and mid bass, formant choir; drums: kick, clap, 808-style metallic hats, snare, toms, crash, impact boom, noise riser, glitch stutter |
| `music.py` | the arrangement: chord timeline, lead motif, per-section drums, sidechain, level automation, reverb/delay buses |
| `sfx.py` | storyboard effects (key ticks, whoosh, shimmer, counter ticks, cloth swish, lock clicks, unlock chord, burn, forward steps, glass, clock ticks, alarm thumps, stamp, row ticks, verified chime, room tone), using the site's palette from SPEC §14.3 |
| `build.py` | renders, masters (glue compression, mono below 120 Hz, limiter, loudness loop), enforces digital silence 21.75–22.0 s and after 71.8 s, writes outputs |
| `qc.py` | checks length, DC, clipping, silences, the drop's energy jump, stereo correlation, low-end mono, click candidates, band balance; draws spectrograms |

Everything placed before the hard cut at 21.75 s is rendered on separate
buses (reverb and delay included) and gated there, so no tail leaks into the
silence.
