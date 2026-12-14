#!/usr/bin/env bash
# Mux the silent renders with the sound agent's mix into the web deliverables.
# Starts at CRF 18 and raises it until each file fits the 20 MB budget.
#   bash scripts/mux.sh        (CRF=18 MAX_MB=20 to override)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=../web/public/film
MIX=audio/out/mix.wav
CRF0=${CRF:-18}
MAX=$(( ${MAX_MB:-20} * 1000 * 1000 ))
mkdir -p "$OUT"
[ -f "$MIX" ] || { echo "missing $MIX" >&2; exit 1; }

enc() { # in out
  local crf=$CRF0
  while :; do
    ffmpeg -y -loglevel error -i "$1" -i "$MIX" -map 0:v:0 -map 1:a:0 \
      -c:v libx264 -preset slow -crf "$crf" -profile:v high -pix_fmt yuv420p \
      -c:a aac -b:a 192k -movflags +faststart -shortest "$2"
    local size; size=$(stat -c %s "$2")
    echo "$2 crf $crf -> $size bytes"
    [ "$size" -le "$MAX" ] && break
    crf=$((crf + 1))
  done
}
enc out/main-silent.mp4 "$OUT/qcloak-film.mp4"
enc out/vertical-silent.mp4 "$OUT/qcloak-film-vertical.mp4"
# poster: the DROP region, tagline up and the lattice half woven (26.4 s)
ffmpeg -y -loglevel error -ss 26.4 -i out/main-silent.mp4 -frames:v 1 -q:v 3 "$OUT/qcloak-film-poster.jpg"
ls -la "$OUT"
