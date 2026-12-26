#!/usr/bin/env sh
# Production start on Linux / macOS: https://localhost:8443  (first run installs everything).
set -e
cd "$(dirname "$0")"
python3 scripts/setup.py --build
exec .school/bin/python backend/run.py
