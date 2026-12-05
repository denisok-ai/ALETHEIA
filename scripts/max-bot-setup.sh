#!/usr/bin/env bash
# @file: max-bot-setup.sh
# @description: Включает бота-собеседника школы в MAX: токен → настройки прода (зашифрован), вебхук,
#   username для кнопки «Открыть в MAX» на сайте. Токен не печатается: файл → ssh → stdin.
# @usage: bash scripts/max-bot-setup.sh <файл-с-токеном> [--delete-file]
#   Без файла (bash scripts/max-bot-setup.sh -) — перевыпустить секрет и переподписать вебхук с сохранённым токеном.
#   Канал MAX (scripts/max-connect.sh) подключайте ДО этого скрипта: после вебхука long polling недоступен.
set -euo pipefail
TOKEN_FILE=${1:?файл с токеном или «-»}
DELETE=${2:-}
AV=root@95.181.224.70
if [ "$TOKEN_FILE" = "-" ]; then
  ssh "$AV" "cd /opt/ALETHEIA && npx tsx --env-file=.env scripts/max-bot-setup.ts < /dev/null"
else
  [ -s "$TOKEN_FILE" ] || { echo "Файл пуст или не найден: $TOKEN_FILE"; exit 1; }
  tr -d ' \r\n' < "$TOKEN_FILE" | ssh "$AV" "cd /opt/ALETHEIA && npx tsx --env-file=.env scripts/max-bot-setup.ts"
fi
if [ "$DELETE" = "--delete-file" ] && [ "$TOKEN_FILE" != "-" ]; then
  shred -u "$TOKEN_FILE" 2>/dev/null || rm -f "$TOKEN_FILE"
  echo "Файл с токеном удалён: $TOKEN_FILE"
fi
