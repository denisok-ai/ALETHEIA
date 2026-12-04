#!/bin/bash
# Ежедневный бэкап прода в Google Drive (rclone remote "gdrive2", до 04.12.2026 — "gdrive").
# Содержимое: SQLite БД (snapshot), .env, nginx-конфиги, cron, systemd-юниты —
# в tar.gz, зашифрованный gpg AES256 (passphrase: /root/.backup-passphrase).
# По воскресеньям дополнительно rclone sync public/uploads (SCORM/медиа) — инкрементально.
# Ротация: Google Drive — 10 дней (daily), локальный staging — 30 дней (архив ~1 МБ).
#
# Сбой (любой шаг, в т.ч. отказ Google Drive) → сообщение админам в Telegram.
# 03–04.12.2026 два дня подряд бэкап молча не уходил в облако: Drive аккаунта
# переполнен (storageQuotaExceeded), а скрипт с set -e просто завершался.
# Локальная копия при этом создаётся ДО выгрузки — её и держим 30 дней.
#
# Установка: см. scripts/setup-backup-gdrive-prod.sh
# Восстановление архива:
#   rclone copy gdrive2:avaterra-backups/daily/aletheia-<TS>.tar.gz.gpg .
#   gpg --batch --passphrase-file /root/.backup-passphrase -d aletheia-<TS>.tar.gz.gpg | tar -xz
set -euo pipefail

APP_ROOT="${APP_ROOT:-/opt/ALETHEIA}"
# С 04.12.2026 — второй аккаунт Google (remote gdrive2, scope drive.file, 5 ТБ):
# первый (gdrive) переполнен — storageQuotaExceeded с 03.12. Архивы до 02.12 остались там.
REMOTE="${REMOTE:-gdrive2:avaterra-backups}"
STAGE="${STAGE:-/root/backups/gdrive-staging}"
PASSFILE="${PASSFILE:-/root/.backup-passphrase}"

# Алерт о сбое — через тот же Telegram-канал, что и у приложения (gost :18080).
alert() {
  local token chats
  token=$(grep -m1 '^TELEGRAM_BOT_TOKEN=' "$APP_ROOT/.env" 2>/dev/null | cut -d= -f2- | tr -d "\"'")
  chats=$(sqlite3 "$APP_ROOT/prisma/dev.db" "select value from SystemSetting where key='telegram_admin_chat_ids';" 2>/dev/null | tr ',; ' '\n\n\n')
  [ -z "$token" ] && return 0
  for c in $chats; do
    curl -s -m 15 -x http://127.0.0.1:18080 "https://api.telegram.org/bot${token}/sendMessage" \
      --data-urlencode "chat_id=$c" --data-urlencode "text=AVATERRA · Бэкап
$1" >/dev/null 2>&1 || true
  done
}
on_error() {
  local why
  why=$(tail -n 3 /var/log/aletheia-backup.log 2>/dev/null | grep -oE 'Error [0-9]+: [^,]*|storageQuotaExceeded' | tail -1)
  alert "Ежедневный бэкап НЕ выгружен в Google Drive (шаг: строка $1). ${why:-см. /var/log/aletheia-backup.log}
Локальная копия на сервере: $(ls -t "$STAGE"/*.gpg 2>/dev/null | head -1 | xargs -r basename) — хранится 30 дней."
}
trap 'on_error $LINENO' ERR

TS=$(date +%Y%m%d-%H%M)
mkdir -p "$STAGE"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# 1) SQLite: консистентный снапшот через .backup (не cp — файл может писаться)
sqlite3 "$APP_ROOT/prisma/dev.db" ".backup $WORK/dev.db"

# 2) Важные настройки
cp "$APP_ROOT/.env" "$WORK/env"
cp /etc/nginx/sites-available/aletheia "$WORK/nginx-aletheia.conf" 2>/dev/null || true
cp /etc/nginx/conf.d/aletheia-cache-maps.conf "$WORK/" 2>/dev/null || true
mkdir -p "$WORK/cron.d" && cp /etc/cron.d/aletheia-* "$WORK/cron.d/" 2>/dev/null || true
mkdir -p "$WORK/systemd" && cp /etc/systemd/system/aletheia*.service "$WORK/systemd/" 2>/dev/null || true

# 3) Архив + шифрование (секреты .env не должны попадать в облако открытыми)
tar -czf "$WORK/aletheia-$TS.tar.gz" -C "$WORK" dev.db env nginx-aletheia.conf cron.d systemd 2>/dev/null \
  || tar -czf "$WORK/aletheia-$TS.tar.gz" -C "$WORK" dev.db env
gpg --batch --yes --symmetric --cipher-algo AES256 \
  --passphrase-file "$PASSFILE" \
  -o "$STAGE/aletheia-$TS.tar.gz.gpg" "$WORK/aletheia-$TS.tar.gz"

# 4) В Google Drive
rclone copy "$STAGE/aletheia-$TS.tar.gz.gpg" "$REMOTE/daily/" --quiet --retries 2 2>>/var/log/aletheia-backup.log

# 5) Еженедельно (воскресенье): uploads — SCORM-курсы, медиатека, обложки
if [ "$(date +%u)" = "7" ]; then
  rclone sync "$APP_ROOT/public/uploads" "$REMOTE/uploads" --quiet || echo "WARN: uploads sync failed"
fi

# 6) Ротация
rclone delete "$REMOTE/daily" --min-age 10d --quiet || true
find "$STAGE" -name "*.gpg" -mtime +30 -delete

echo "OK aletheia-$TS.tar.gz.gpg -> $REMOTE/daily/"
