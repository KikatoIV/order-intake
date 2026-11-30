#!/usr/bin/env bash
# Starts the API and, when frontend/ is present, the Angular dev server.
set -euo pipefail

cd "$(dirname "$0")"

child_pids=()

kill_tree() {
  local pid="$1"
  local child
  [[ -z "$pid" ]] && return 0
  if command -v pgrep >/dev/null 2>&1; then
    for child in $(pgrep -P "$pid" 2>/dev/null || true); do
      kill_tree "$child"
    done
  fi
  kill "$pid" 2>/dev/null || true
}

cleanup() {
  local pid
  for pid in "${child_pids[@]:-}"; do
    kill_tree "$pid"
  done
  child_pids=()
}

trap cleanup EXIT
trap 'cleanup; exit 0' INT TERM

fail() {
  echo "$1" >&2
  exit 1
}

if ! command -v dotnet >/dev/null 2>&1; then
  fail "The .NET 8 SDK was not found.
Install it from https://dotnet.microsoft.com/download/dotnet/8.0
and then run this script again."
fi

if ! dotnet --list-sdks 2>/dev/null | grep -Eq '^8\.'; then
  echo "The .NET 8 SDK was not found. Installed SDKs:" >&2
  dotnet --list-sdks >&2 || true
  fail "Install the .NET 8 SDK from https://dotnet.microsoft.com/download/dotnet/8.0
and then run this script again."
fi

if [[ -f frontend/package.json ]]; then
  if ! command -v node >/dev/null 2>&1; then
    fail "Node.js 22.22.3 or newer (also 24.15+, or 26+) was not found.
Angular 22 does not run on Node 18 or 20.
Install it from https://nodejs.org/ and then run this script again."
  fi

  node_version="$(node -v 2>/dev/null || true)"
  node_version="${node_version#v}"
  node_version="${node_version#V}"
  IFS='.' read -r node_major node_minor node_patch <<<"${node_version}.0.0"
  node_major="${node_major%%[^0-9]*}"
  node_minor="${node_minor%%[^0-9]*}"
  node_patch="${node_patch%%[^0-9]*}"
  node_major="${node_major:-0}"
  node_minor="${node_minor:-0}"
  node_patch="${node_patch:-0}"

  node_ok=0
  if [[ "$node_major" -eq 22 ]]; then
    if [[ "$node_minor" -gt 22 || ( "$node_minor" -eq 22 && "$node_patch" -ge 3 ) ]]; then
      node_ok=1
    fi
  elif [[ "$node_major" -eq 24 ]]; then
    if [[ "$node_minor" -ge 15 ]]; then
      node_ok=1
    fi
  elif [[ "$node_major" -ge 26 ]]; then
    node_ok=1
  fi

  if [[ "$node_ok" -ne 1 ]]; then
    fail "Node.js 22.22.3 or newer (also 24.15+, or 26+) is required.
Angular 22 does not run on Node 18 or 20.
Found: v${node_version}
Install it from https://nodejs.org/ and then run this script again."
  fi
fi

echo "Restoring .NET projects..."
dotnet restore

if [[ -f frontend/package.json ]]; then
  if [[ ! -d frontend/node_modules ]]; then
    echo "Installing frontend dependencies (first run)..."
    (cd frontend && npm ci)
  fi
fi

echo "API:     http://localhost:5000"
echo "Swagger: http://localhost:5000/swagger"
if [[ -f frontend/package.json ]]; then
  echo "UI:      http://localhost:4200"
else
  echo "UI:      frontend/ is not in this checkout, so it was not started."
fi
echo "Press Ctrl+C to stop."

dotnet run --project src/OrderIntake.Api --launch-profile http &
child_pids+=("$!")

if [[ -f frontend/package.json ]]; then
  npm --prefix frontend start &
  child_pids+=("$!")
fi

wait
