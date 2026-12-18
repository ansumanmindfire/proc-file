#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run fixtures
node --import tsx scripts/smoke.ts
