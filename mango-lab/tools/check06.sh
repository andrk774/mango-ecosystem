#!/usr/bin/env bash
# Hardware-free test lane. A fresh test profile and temporary scores per run.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
export FPV_SCORES="$tmp/scores.json" MANGO_PORT=${MANGO_PORT:-18950}
unset GEMINI_API_KEY
python3 tools/boards.py
npm run build
python3 tools/manual.py
python3 tools/sbom.py
npm test
npm run test:07
g++ -std=c++17 -Wall -Werror -fsanitize=undefined tests/practicum07.cpp -o "$tmp/practicum"
"$tmp/practicum"
npm run test:cache
node tests/engineering06service.cjs
node tests/flight06-restart.mjs
npm run test:race
npm run test:arena
python3 tests/stepper.py
g++ -std=c++17 -Wall -Werror -fsanitize=undefined tests/motion.cpp -o "$tmp/motion"
"$tmp/motion"
# The extracted sources can be under an unrelated or inaccessible .git directory.
(cd mqtt && go test -buildvcs=false -count=1 ./... && go vet -buildvcs=false ./... && go build -buildvcs=false -trimpath -o "$tmp/broker" .)
python3 tests/broker.py "$tmp/broker"
python3 tests/dashboard.py "$tmp/broker" "$tmp"
node tools/serve.cjs >"$tmp/app.log" 2>&1 &
server=$!
export FPV_PORT=${FPV_PORT:-18951}
FPV_SCORES="$tmp/flight.json" node dist/race.cjs >"$tmp/flight.log" 2>&1 &
race=$!
trap 'kill -TERM "$race" "$server" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$server" || { cat "$tmp/app.log"; exit 1; }
export SCREEN_DIR="$tmp"
for suite in flash06 acceptance06 vault06 engineering06 experiments06 experiments06_panels flight06 lifecycle hub unified studio07 workspace07 engineering07 practicum07 flight07 soak06; do
  echo "Chromium · $suite"
  python3 -u "tests/$suite.py"
done
echo "Studio checks passed"
