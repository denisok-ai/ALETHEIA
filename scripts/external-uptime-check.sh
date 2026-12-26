#!/bin/bash
# Внешний сторож avaterra-school.ru: работает на ДРУГОМ сервере владельца (Oprosly, 185.149.147.170).
#
# Зачем: uptime-watchdog.sh живёт на самом VPS и молчит, если остановлен весь сервер (простой 21–22.12.2026, ~12,5 ч).
# Дублирует .github/workflows/uptime.yml: расписание GitHub срабатывает с большими задержками.
#
# Установка на Oprosly:
#   /usr/local/sbin/avaterra-uptime-check.sh  (755)
#   /etc/avaterra-uptime.env                  (600: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)
#   /etc/cron.d/avaterra-uptime               */5 * * * * root /usr/local/sbin/avaterra-uptime-check.sh
# Сменили токен @AvaterraProBot — обновите его и в /etc/avaterra-uptime.env.
# Адрес сайта на Oprosly закреплён в /etc/hosts: сбой DNS этот сторож не заметит.
set -uo pipefail

ENV_FILE="${ENV_FILE:-/etc/avaterra-uptime.env}"
HEALTH_URL="${HEALTH_URL:-https://avaterra-school.ru/api/health}"
STATE_DIR="${STATE_DIR:-/var/lib/avaterra-uptime}"
LOG="${LOG:-/var/log/avaterra-uptime.log}"
PREFIX="${PREFIX:-}"
THRESHOLD=2        # две неудачи подряд: деплой сайта занимает секунды
REMIND_SEC=3600

mkdir -p "$STATE_DIR"
read_num() {
  local v
  v=$(cat "$STATE_DIR/$1" 2>/dev/null || echo 0)
  case "$v" in '' | *[!0-9]*) v=0 ;; esac
  echo "$v"
}

# Код возврата 0 — Telegram принял сообщение. Токен идёт через stdin, чтобы не светиться в списке процессов.
notify() {
  local token chat
  token=$(grep -m1 '^TELEGRAM_BOT_TOKEN=' "$ENV_FILE" | cut -d= -f2-)
  chat=$(grep -m1 '^TELEGRAM_CHAT_ID=' "$ENV_FILE" | cut -d= -f2-)
  [ -n "$token" ] && [ -n "$chat" ] || return 1
  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$token" |
    curl -sS --fail --max-time 20 -o /dev/null -K - -d "chat_id=$chat" --data-urlencode "text=$PREFIX$1" 2>>"$LOG"
}

now=$(date +%s)
code=$(curl -sS --max-time 20 -o /dev/null -w '%{http_code}' "$HEALTH_URL" 2>/dev/null)
code=${code:-000}
fails=$(read_num fails)
since=$(read_num since)
alerted=$(read_num alerted)

if [ "$code" = "200" ]; then
  if [ "$alerted" -gt 0 ]; then
    # Не доставлено — состояние не сбрасываем, повторим через 5 минут.
    notify "✅ avaterra-school.ru снова работает. Не отвечал около $(((now - since) / 60)) мин." || exit 1
    echo "$(date -Iseconds) восстановлен" >>"$LOG"
  fi
  echo 0 >"$STATE_DIR/fails"
  echo 0 >"$STATE_DIR/alerted"
  exit 0
fi

[ "$fails" -eq 0 ] && since=$now && echo "$since" >"$STATE_DIR/since"
fails=$((fails + 1))
echo "$fails" >"$STATE_DIR/fails"
echo "$(date -Iseconds) не отвечает (код $code), подряд: $fails" >>"$LOG"

if [ "$fails" -ge "$THRESHOLD" ] && [ $((now - alerted)) -ge "$REMIND_SEC" ]; then
  notify "🔴 avaterra-school.ru не отвечает около $(((now - since) / 60)) мин (код $code). Проверка с другого сервера. Первым делом посмотрите оплату и статус VPS в кабинете IHC." &&
    echo "$now" >"$STATE_DIR/alerted"
fi
exit 1
