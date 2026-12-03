# VEVA NODE

Panel server mini untuk HP Android lewat Termux. Satu file, **tanpa dependency**.

## Fitur
- **Monitor** — CPU, RAM, disk, uptime, IP, proses, baterai (`termux-api`)
- **File manager** — lihat, edit, upload, download, rename, hapus
- **Terminal** — shell dengan output streaming
- **Database** — SQLite (`node:sqlite`, Node >= 22.5)
- **Apps** — process manager: project kamu jalan terus, auto-restart saat crash, lihat log live
- **Site** — hosting statis dari `data/www` di `/site/`
- Tema *liquid glass*

## Instalasi (Termux)
```sh
pkg install git
git clone https://github.com/USERNAME/veva-node.git
cd veva-node
sh install.sh
VEVA_PASS=passwordmu sh start.sh   # background, tetap jalan saat layar mati
```
Buka `http://localhost:8080`. Berhenti: `sh stop.sh`. Log: `data/veva.log`.

## Supaya tidak mati saat ditinggal
1. `start.sh` memakai `termux-wake-lock` + loop auto-restart.
2. Android: Setelan > Aplikasi > Termux > Baterai > **Tanpa batasan** (matikan optimasi baterai).
3. Kunci Termux di recent apps (tahan kartu > Kunci), jangan di-swipe.
4. Auto-start saat reboot: pasang **Termux:Boot** (F-Droid), buka sekali.
5. Project di tab **Apps** otomatis hidup lagi bersama panel.

## Konfigurasi (env)
| Variabel | Default | Fungsi |
|---|---|---|
| `VEVA_PASS` | acak (tampil di terminal) | Password login |
| `PORT` | `8080` | Port server |
| `VEVA_ROOT` | `$HOME` | Batas folder file manager & terminal |

## Keamanan
Panel ini bisa menjalankan perintah di HP. Pakai password kuat, jangan expose langsung ke internet tanpa HTTPS (mis. Cloudflare Tunnel).

## Lisensi
MIT
