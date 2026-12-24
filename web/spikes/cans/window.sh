#!/bin/bash
# All timed comparisons of docs/media-speed.md for one quiet window. The most important ones come first, so a window that ends early still has the
# main answer. It builds nothing: start the servers with serve.sh before. Run it in web/.
# Usage: ../tools/heavy-run.sh --quiet-window --no-docker --name NAME -- spikes/cans/window.sh DIRECTORY [MINUTES]
set -u
out=${1:?'a directory for the results'}
end=$((SECONDS + ${2:-19} * 60))
mkdir -p "$out"
can='cans&front=32&back=8&order=middle&backLast=1'
A=1920x1080@1
B=1440x900@2

# stage NAME SECONDS SCRIPT ARGUMENT... runs one part and stops it before the end of the window
stage() {
  local name=$1 most=$2 left=$((end - SECONDS)) begin=$SECONDS code
  shift 2
  [ "$left" -lt 25 ] && { echo "$name: no time left" >> "$out/log.txt"; return 1; }
  [ "$most" -gt "$left" ] && most=$left
  timeout "$most" node "spikes/cans/$1" "${@:2}" > "$out/$name.txt" 2>&1
  code=$?
  echo "$(date +%H:%M:%S) $name: code $code after $((SECONDS - begin)) s, load $(uptime | sed 's/.*averages*: //')" >> "$out/log.txt"
  return $code
}
# copies SIZE FACTOR FALLBACK writes the number of copies for which a full frame of the books needs FACTOR times its time
copies() {
  node -e '
    const { readFileSync } = require("node:fs")
    const [, out, size, factor, fallback] = process.argv
    try {
      const least = (count) => Number(readFileSync(`${out}/calibrate-${size}-${count}.txt`, "utf8").split("\n").find((line) => line.startsWith("books |")).split("|")[3])
      const [one, low, high] = [least(1), least(8), least(24)]
      const count = Math.round(24 + (factor * one - high) / ((high - low) / 16))
      console.log(count > 1 && count < 100 ? count : fallback)
    } catch { console.log(fallback) }' "$out" "$@"
}

echo "$(date +%H:%M:%S) start, load $(uptime | sed 's/.*averages*: //')" > "$out/log.txt"
for size in $A $B; do
  for count in 1 8 24; do stage "calibrate-$size-$count" 45 cost.ts "$size" "$count" 4 books; done
done
old=(); iris=()
for size in $A $B; do
  o=$(copies "$size" 25 36); i=$(copies "$size" 7 10)
  old+=("$o"); iris+=("$i")
  echo "$size: $o copies for the laptop of 2015, $i for Iris Xe" >> "$out/log.txt"
done
main='lever,scroll,book out,book back,lamp off'
ONLY=$main stage "2015-$A" 170 motions.ts $A "${old[0]}" 1 2 books "$can"
ONLY=$main stage "2015-$B" 170 motions.ts $B "${old[1]}" 1 2 books "$can"
ONLY=$main stage "iris-$A" 150 motions.ts $A "${iris[0]}" 1 2 books "$can"
ONLY=$main stage "iris-$B" 150 motions.ts $B "${iris[1]}" 1 2 books "$can"
ONLY='lever,scroll' stage "scripts-$A" 90 motions.ts $A 1 6 2 books "$can"
stage "shadows" 90 cost.ts $A "${old[0]}" 6 "$can" "$can&shadow=light" "$can&shadow=row" "$can&shadow=none"
stage "bands" 60 bands.ts $A 6 books "$can"
stage "things" 120 cost.ts $A "${old[0]}" 6 "$can" "$can&fins=0" "$can&fins=0&rails=0" "$can&stacks=1" "$can&cases=1" "$can&open=20"
ONLY='tidy up,lamp on' stage "2015-rest-$A" 170 motions.ts $A "${old[0]}" 1 2 books "$can"
stage "mesh" 90 cost.ts $A "${old[0]}" 6 "$can" "$can&profile=5" "$can&profile=9" "$can&program=own"
stage "compile" 40 compile.ts 'cans&program=own' books
# The same again, in new pages.
ONLY=$main stage "2015-again-$A" 170 motions.ts $A "${old[0]}" 1 2 books "$can"
ONLY=$main stage "2015-again-$B" 170 motions.ts $B "${old[1]}" 1 2 books "$can"
echo "$(date +%H:%M:%S) end" >> "$out/log.txt"
