#!/usr/bin/env bash
# @file: max-bot-setup.sh
# @description: Подключает школу к общему боту MAX «Эхотека» (маршрут avaterra в Oprosly):
#   токен общего бота → настройки прода (зашифрован), секрет маршрута → файл владельцу, кнопка на сайте.
#   Подписку бота НЕ трогает (её держит Oprosly). Токен и секрет на экран не выводятся.
# @usage:
#   bash scripts/max-bot-setup.sh --token-from ~/.secrets/opusdata-bots.env   # токен общего бота (строка MAX_BOT_TOKEN=)
#   bash scripts/max-bot-setup.sh --enable                                     # после маршрута в Oprosly — включить кнопку
#   Доп. флаг: --new-secret — перевыпустить секрет маршрута (потом обновить его в Oprosly).
#   Секрет пишется в ~/.secrets/avaterra-max-route.secret (0600) → MAX_ROUTE_SECRET_AVATERRA в .env Oprosly.
set -euo pipefail
AV=root@95.181.224.70
OUT="$HOME/.secrets/avaterra-max-route.secret"
TOKEN_FROM=
PASS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --token-from) TOKEN_FROM=${2:?путь к файлу}; shift 2 ;;
    --enable|--new-secret) PASS+=("$1"); shift ;;
    *) echo "Неизвестный аргумент: $1"; exit 1 ;;
  esac
done
mkdir -p "$(dirname "$OUT")"; umask 077
REMOTE="cd /opt/ALETHEIA && npx tsx --env-file=.env scripts/max-bot-setup.ts ${PASS[*]:-}"
if [ -n "$TOKEN_FROM" ]; then
  [ -s "$TOKEN_FROM" ] || { echo "Файл пуст или не найден: $TOKEN_FROM"; exit 1; }
  # Файл вида KEY=VALUE (берём MAX_BOT_TOKEN=) или файл с одним токеном.
  if grep -q '^MAX_BOT_TOKEN=' "$TOKEN_FROM"; then
    grep '^MAX_BOT_TOKEN=' "$TOKEN_FROM" | head -1 | cut -d= -f2- | tr -d ' \r\n"'"'"
  else
    tr -d ' \r\n' < "$TOKEN_FROM"
  fi | ssh "$AV" "$REMOTE" | sed -n 's/^SECRET=//p' > "$OUT"
else
  ssh "$AV" "$REMOTE < /dev/null" | sed -n 's/^SECRET=//p' > "$OUT"
fi
[ -s "$OUT" ] && echo "Секрет маршрута: $OUT (впишите в Oprosly как MAX_ROUTE_SECRET_AVATERRA)."
