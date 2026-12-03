#!/data/data/com.termux/files/usr/bin/sh
cd "$(dirname "$0")" || exit 1
[ -f data/veva.pid ] && kill "$(cat data/veva.pid)" 2>/dev/null; rm -f data/veva.pid
pkill -f "node server.js" 2>/dev/null
command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock
echo "VEVA NODE berhenti."
