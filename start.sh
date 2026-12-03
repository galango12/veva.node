#!/data/data/com.termux/files/usr/bin/sh
# Jalankan VEVA NODE di background, tetap hidup walau Termux ditutup / layar mati.
cd "$(dirname "$0")" || exit 1
mkdir -p data
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock
if [ -f data/veva.pid ] && kill -0 "$(cat data/veva.pid)" 2>/dev/null; then echo "Sudah jalan (pid $(cat data/veva.pid))"; exit 0; fi
nohup sh -c 'while true; do node server.js >> data/veva.log 2>&1; echo "[restart $(date)]" >> data/veva.log; sleep 3; done' >/dev/null 2>&1 &
echo $! > data/veva.pid
echo "VEVA NODE jalan di background. Log: data/veva.log  | Stop: sh stop.sh"
