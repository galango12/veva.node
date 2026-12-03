#!/data/data/com.termux/files/usr/bin/sh
# Installer VEVA NODE untuk Termux
pkg update -y && pkg install -y nodejs git termux-api
DIR="$(cd "$(dirname "$0")" && pwd)"
# Auto-start saat HP reboot (butuh app Termux:Boot dari F-Droid, buka sekali)
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/veva-node <<BOOT
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
VEVA_PASS="\${VEVA_PASS:-$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')}" sh "$DIR/start.sh"
BOOT
chmod +x ~/.termux/boot/veva-node start.sh stop.sh
echo "Selesai. Jalankan: VEVA_PASS=passwordmu sh start.sh"
