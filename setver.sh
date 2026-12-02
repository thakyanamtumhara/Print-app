#!/bin/sh
# ./setver.sh 2026.12.02.3 "what is new"  → one web version in index.html, sw.js, version.json
set -e
cd "$(dirname "$0")"
V="$1"; NOTE="${2:-}"
[ -n "$V" ] || { echo "usage: ./setver.sh <version> [note]"; exit 1; }
perl -pi -e "s/\?v=20\d\d\.\d\d\.\d\d\.\d+/?v=$V/g; s/PRINT_WEB_VERSION='[^']*'/PRINT_WEB_VERSION='$V'/" index.html
perl -pi -e "s/^var V = '[^']*';/var V = '$V';/" sw.js
printf '{"v":"%s","note":"%s"}\n' "$V" "$NOTE" > version.json
grep -n "$V" index.html sw.js version.json
