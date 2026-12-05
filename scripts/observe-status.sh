#!/bin/bash
# 长周期观察：每分钟记录一次所有账号的实例/保活/中继状态。
# 用法：nohup ./scripts/observe-status.sh >/dev/null 2>&1 &
# 产出：$TA_DATA_DIR/observe/status-YYYYMMDD.csv 与 raw.jsonl
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

BASE="http://127.0.0.1:${PORT:-8590}"
DATA_DIR="${TA_DATA_DIR:-$ROOT/data}"
if [ -f "$ROOT/data/.secret" ] && [ -z "${TA_DATA_DIR:-}" ]; then
  DATA_DIR="$ROOT/data"
fi
OUT="$DATA_DIR/observe"
mkdir -p "$OUT"

COOKIE="$(mktemp)"
trap 'rm -f "$COOKIE"' EXIT

login() {
  [ -n "${TA_PANEL_USER:-}" ] || return 0
  curl -fsS -c "$COOKIE" -X POST "$BASE/api/panel/login" \
    -H 'Content-Type: application/json' \
    -d "{\"user\":\"$TA_PANEL_USER\",\"password\":\"$TA_PANEL_PASSWORD\"}" >/dev/null 2>&1
}

fetch() {
  body="$(curl -fsS -b "$COOKIE" "$BASE/api/accounts" 2>/dev/null)" || body=''
  if [ -z "$body" ] || printf '%s' "$body" | grep -q '"code":"unauthorized"'; then
    login
    body="$(curl -fsS -b "$COOKIE" "$BASE/api/accounts" 2>/dev/null)" || body=''
  fi
}

login
n=0
while true; do
  TS="$(date -Is)"
  CSV="$OUT/status-$(date +%Y%m%d).csv"
  [ -f "$CSV" ] || echo 'ts,account,state,status,reason,hibernation,relay,relay_bound_at,peer_online,heartbeats,cycles,healed,error' >>"$CSV"
  fetch
  if [ -n "$body" ]; then
    n=$((n + 1))
    if [ $((n % 10)) -eq 1 ]; then
      printf '%s\t%s\n' "$TS" "$body" >>"$OUT/raw.jsonl"
    fi
    printf '%s' "$body" | jq -r --arg ts "$TS" '
      .accounts[] | [
        $ts, .name,
        (.keepalive.state // ""),
        (.keepalive.instance_status | tostring),
        (.keepalive.instance_status_reason | tostring),
        (.keepalive.hibernation | tostring),
        (.keepalive.relay_state | tostring),
        (.keepalive.relay_bound_at | tostring),
        (.keepalive.relay_peer_online | tostring),
        (.keepalive.heartbeats | tostring),
        (.keepalive.cycles | tostring),
        (.keepalive.healed | tostring),
        (.keepalive.last_error // "")
      ] | @csv' >>"$CSV" 2>/dev/null \
      || echo "$TS,parse-failed,,,,,,,,,,,," >>"$CSV"
  else
    echo "$TS,probe-failed,,,,,,,,,,,," >>"$CSV"
  fi
  sleep 60
done
