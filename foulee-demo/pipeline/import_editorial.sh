#!/bin/sh
# Grow the catalog from Deezer editorial playlists (public API, no key), beat_this on each preview.
# Run from foulee-demo/pipeline. ~1 h on CPU for all of them; tracks already in the catalog are skipped.
# Then: .venv/bin/python validate.py --no-clicks
cd "$(dirname "$0")"
for spec in \
  "1719648481 rap-us"  "7662551722 rap-us"  \
  "1605267425 rap-fr"  "1071669561 rap-fr"  \
  "2021626162 rnb"     \
  "2532117644 pop"     "1358731495 pop"     "8282573142 pop"  "8326097522 pop" \
  "1902101402 electro" "1459249921 electro" "2055454184 electro" \
  "1924357302 rock"    "1306931615 rock"
do
  set -- $spec
  echo "### playlist $1 ($2)"
  .venv/bin/python deezer_import.py "$1" --genre "$2" --limit 45 2>&1 | grep -E "^playlist|usable"
done
