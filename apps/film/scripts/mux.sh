#!/usr/bin/env bash
# Mux the silent renders with the sound agent's mix into the web deliverables.
# The film is dense (moving threads, grain), so CRF 18 lands far above the
# 20 MB budget (about 64 MB). Instead: two pass H.264 at the bitrate that fills
# the budget exactly, which is the best quality for that size.
#   bash scripts/mux.sh            (MAX_MB=20 to override)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=../web/public/film
MIX=audio/out/mix.wav
MAX_MB=${MAX_MB:-20}
ABR=192   # kbit/s audio
DUR=72
# 4% container and rate control margin
VBR=$(( (MAX_MB * 8000 * 96 / 100) / DUR - ABR ))
mkdir -p "$OUT"
[ -f "$MIX" ] || { echo "missing $MIX" >&2; exit 1; }
LOG=$(mktemp -d)/x264

enc() { # in out
  ffmpeg -y -loglevel error -i "$1" -c:v libx264 -preset slow -b:v "${VBR}k" -pass 1 -passlogfile "$LOG" \
    -profile:v high -pix_fmt yuv420p -an -f null /dev/null
  ffmpeg -y -loglevel error -i "$1" -i "$MIX" -map 0:v:0 -map 1:a:0 \
    -c:v libx264 -preset slow -b:v "${VBR}k" -maxrate "$((VBR * 3))k" -bufsize "$((VBR * 4))k" -pass 2 -passlogfile "$LOG" \
    -profile:v high -pix_fmt yuv420p -c:a aac -b:a "${ABR}k" -movflags +faststart -shortest "$2"
  echo "$2 $(stat -c %s "$2") bytes (video ${VBR}k)"
}
enc out/main-silent.mp4 "$OUT/qcloak-film.mp4"
enc out/vertical-silent.mp4 "$OUT/qcloak-film-vertical.mp4"
# poster: the DROP region, tagline up and the lattice half woven (26.4 s)
ffmpeg -y -loglevel error -ss 26.4 -i out/main-silent.mp4 -frames:v 1 -q:v 3 "$OUT/qcloak-film-poster.jpg"
ls -la "$OUT"
