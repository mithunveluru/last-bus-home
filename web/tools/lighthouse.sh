#!/bin/sh
# Scores the production build with the mobile profile. Reports go to build/.
# Extra arguments go to Lighthouse. The default CPU throttle assumes a fast, idle machine, so
# check the printed benchmark index before trusting the performance score.
set -eu
cd "$(dirname "$0")/.."
mkdir -p ../build
node tools/serve.ts 4175 &
server=$!
trap 'kill $server' EXIT
CHROME_PATH="${CHROME_PATH:-$(node -p "require('@playwright/test').chromium.executablePath()")}"
export CHROME_PATH
npx --yes lighthouse@13.9.1 http://127.0.0.1:4175/ --quiet \
  --only-categories=performance,accessibility,best-practices \
  --chrome-flags="--headless=new --no-sandbox ${GPU_FLAGS:---use-angle=swiftshader --enable-unsafe-swiftshader}" \
  --output=json --output-path=../build/lighthouse.json "$@"
node -e "
const r = JSON.parse(require('fs').readFileSync('../build/lighthouse.json', 'utf8'));
console.log('Benchmark index', r.environment.benchmarkIndex);
for (const c of Object.values(r.categories)) console.log(c.title, Math.round(c.score * 100));
for (const id of ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index', 'total-byte-weight'])
  console.log(r.audits[id].title, r.audits[id].displayValue);
"
