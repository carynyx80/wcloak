# Qcloak film: storyboard and timing contract

This file is the single source of truth for the visuals agent and the sound agent. Times are exact.

## Format
- Main cut: 1920×1080, 30 fps, 72.0 s (2,160 frames). Vertical cut: 1080×1920, same timeline and audio.
- Music: 120 BPM, 4/4. 1 beat = 0.5 s, 1 bar = 2.0 s, 36 bars. Bar n starts at (n−1)×2 s.
- Key: D minor (moody, airy, modern electronic; think dark ambient pads + soft sub bass + crisp minimal percussion + one big drop).
- Palette (from the site): ink #07080c, weave #0f1118, mist #ece9f3, shade #8e8a9f, moon #6ff0d2 (primary), ember #ff5a6e (burned keys, danger), lamp #f3c56b (warnings, countdowns).
- Type: Fraunces (display, italic for emphasis), Manrope (UI), IBM Plex Mono (hex, numbers).
- Logo: `apps/web/public/brand/qcloak-mark-transparent.png` (teal hooded cloak with keyhole).
- Copy rules: calm, short sentences. No dashes of any kind (no "—", "–", or " - " as punctuation). No hype words ("unhackable", "guaranteed", "military-grade"), no profit language. Say "Unaudited" in the outro.

## Scenes

| # | Time (s) | Bars | Visual | On-screen text | Audio cues |
|---|---|---|---|---|---|
| 1 | 0.0–6.0 | 1–3 | Black. A 130-char hex public key types itself in IBM Plex Mono, moon glow, small label "example key". Slow push in. | "Your wallet key is showing." (appears at 3.5) | Room tone; soft key ticks on each typed char (0.3–3.0, ~40 ticks); a single low pad swell from 2.0. |
| 2 | 6.0–14.0 | 4–7 | A transaction card slides up and "sends". Its signature (r, s, v) unravels into threads that re-form into the public key. A glowing line connects signature → key. | "Send one transaction." (6.5) then "Your public key is now public. Forever." (10.0) | Whoosh on send at 7.0; data-scatter shimmer 8.0–9.5; pulse/kick starts at 8.0 (quarter notes, quiet); first chord change at 10.0. |
| 3 | 14.0–22.0 | 8–11 | Quantum threat. A grid of qubits doubles 1→2→4…→1,024 cells (labelled "simulation"). A period wave sweeps across. The public key cracks; fragments reveal a red private key. Screen gets tense, slight chromatic aberration. | "A large quantum computer could turn it into your private key." (15.0) then "Shor's algorithm. Same math, faster machine." (18.5) | Rising riser 14.0→22.0; arpeggio 16ths enter at 16.0; glitch stabs at 19.0, 20.0, 21.0, 21.5; hard cut to silence at 21.75. |
| 4 | 22.0–24.0 | 12 | Silence beat: pure black, then at 23.0 the logo fades up with a moon seam of light, wordmark "Qcloak" in Fraunces. | "Qcloak" (23.0) | 0.25 s total silence (21.75–22.0), then sub drone; reversed cymbal 22.5→24.0 into the DROP at exactly 24.0. |
| 5 | 24.0–34.0 | 13–17 | THE DROP. Threads stream in from the edges and weave a 32×32 lattice (1,024 cells), a counter ticks 0000→1024. The woven veil sweeps across and covers the exposed key; a moon seam runs along the hem. | "Pull a cloak over your keys." (24.5) then "1,024 one time keys. One root on chain." (29.0) | DROP at 24.0: full beat (kick, sub bass, clap on 2 and 4, airy pad, lead motif). Counter ticks in rhythm 24.5–28.5. Cloth swish at 30.0 (veil sweep). |
| 6 | 34.0–44.0 | 18–22 | Two keys. Split screen: left "Your wallet", right "One time signature" (2,500 bytes, 67 chains). A withdraw request needs both locks to turn. Then one cell in the lattice burns ember and stitches closed. | "Moving funds takes two keys." (34.5) then "Your wallet, plus a one time signature." (37.0) then "Each key signs once. Then it burns." (40.5) | Two lock clicks at 37.5 and 38.0; satisfying unlock chord 38.5; burn sound (noise click + falling sine 660→330 Hz) at 41.0; music continues, slightly thinner (drop the clap). |
| 7 | 44.0–52.0 | 23–26 | Hash chain: 16 nodes in a line, a glowing bead steps forward node by node. A "back" arrow tries to reverse and shatters. | "Hash chains only run forward." (44.5) then "No shortcut back. Not even for a quantum computer." (48.0) | Tick on each forward step (44.5–47.5, 8 steps on 8th notes); glass break at 49.0; pad swell. |
| 8 | 52.0–60.0 | 27–30 | Safety exit. A timeline bar: "Exit requested" → 14 day countdown in lamp color (days tick 14→0 fast) → a cancel stamp with a one time key. | "Lost your key file? Your wallet alone can exit." (52.5) then "It waits 14 days, in plain sight." (55.0) then "Your one time key can cancel it." (57.5) | Clock ticks under the countdown 55.0–57.0 (accelerating); soft alarm thump ×2 at 57.5; cancel stamp hit at 58.0. |
| 9 | 60.0–66.0 | 31–33 | Verify it yourself. A proof panel: 28 rows tick green one by one ("28 of 28 match"), then 5 contract addresses with "code hash match". Small text "Robinhood Chain · chain id 4663". | "No admin over your funds." (60.5) then "Verify it yourself." (63.0) | Soft "verified" chime (E5→B5) at 62.5 after the rows fill (rows tick 60.5–62.4 as 16ths); music starts resolving. |
| 10 | 66.0–72.0 | 34–36 | Outro. Logo centered, wordmark, URL "qcloak.xyz", handle "@qcloakx", small "Live on Robinhood Chain. Unaudited." Threads settle, fade to ink at 71.0. | as described (66.5 onward) | Final chord at 66.0 (Dmaj9 lift, hopeful), gentle tail; music fades by 71.5; last soft cloth swish 70.5; silence at 72.0. |

## Deliverables and paths
- Visuals agent: `apps/film/` (renderer source), silent renders `apps/film/out/main-silent.mp4` and `apps/film/out/vertical-silent.mp4`.
- Sound agent: `apps/film/audio/` (generator source), `apps/film/audio/out/music.wav`, `sfx.wav`, `mix.wav` (48 kHz stereo, exactly 72.000 s, loudness normalized to about −14 LUFS integrated, true peak ≤ −1 dBTP).
- Final mux (visuals agent, once `mix.wav` exists): `apps/web/public/film/qcloak-film.mp4` (H.264 high, yuv420p, AAC 192k, faststart, target ≤ 20 MB), `qcloak-film-vertical.mp4`, `qcloak-film-poster.jpg`.
