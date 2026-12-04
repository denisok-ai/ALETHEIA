#!/usr/bin/env bash
# Сторож Telegram-egress: автопереключение основной канал ↔ резерв.
#
# Цепочка приложения: HTTPS_PROXY=127.0.0.1:18080 (gost, unit outline-telegram-proxy)
#   → основной: SOCKS 127.0.0.1:1091 (openconnect-telegram, ocserv NL5)
#   → резерв:   SOCKS 127.0.0.1:1092 (xray-tg-reserve, VLESS+XHTTP+REALITY через
#               релеи NL5b 91.84.101.45:8444/HEL/NY, ключ avaterra-tg от проекта VPN, 04.12.2026; nl6 удалён владельцем)
#
# Логика (cron раз в минуту, /etc/cron.d/telegram-egress-failover):
#   - на основном и он 3 пробы подряд мёртв, а резерв жив → переключаем gost на резерв;
#   - на резерве и основной 5 проб подряд жив → возвращаемся на основной
#     (гистерезис, чтобы не дёргать gost при мигающем туннеле).
#   Переключение = drop-in gost с другим -F и рестарт gost (~1 с простоя).
#   Каждое переключение — сообщение админам в Telegram (уже через рабочий канал).
#   Общий сторож приложения (/api/cron/telegram-egress) смотрит итог через 18080
#   и при полном отказе обоих каналов пишет на почту — его не дублируем.
#
# Состояние: /var/lib/telegram-egress/{active,primary_fail,primary_ok}. Лог: /var/log/telegram-egress-failover.log
# Ручное: FORCE=reserve|primary bash telegram-egress-failover.sh
set -uo pipefail

STATE_DIR=/var/lib/telegram-egress
LOG=/var/log/telegram-egress-failover.log
DROPIN_DIR=/etc/systemd/system/outline-telegram-proxy.service.d
DROPIN="$DROPIN_DIR/warp-fallback.conf" # имя историческое: сюда gost смотрит с 12.08
PRIMARY_PORT=1091
RESERVE_PORT=1092
FAIL_TO_SWITCH=3
OK_TO_RETURN=5
ENV_FILE=/opt/ALETHEIA/.env
DB=/opt/ALETHEIA/prisma/dev.db

mkdir -p "$STATE_DIR"
log() { echo "$(date -Iseconds) $*" >> "$LOG"; }
get() { cat "$STATE_DIR/$1" 2>/dev/null || echo "${2:-0}"; }
put() { echo "$2" > "$STATE_DIR/$1"; }

# Живой = api.telegram.org отвечает через этот SOCKS (любой HTTP-код, обычно 302).
probe() {
  local code
  code=$(curl -s -o /dev/null -m 12 -w '%{http_code}' --socks5-hostname "127.0.0.1:$1" https://api.telegram.org/ 2>/dev/null)
  [[ "$code" =~ ^[1-5][0-9][0-9]$ ]]
}

notify() {
  local token chats
  token=$(grep -m1 '^TELEGRAM_BOT_TOKEN=' "$ENV_FILE" | cut -d= -f2- | tr -d "\"'")
  chats=$(sqlite3 "$DB" "select value from SystemSetting where key='telegram_admin_chat_ids';" 2>/dev/null | tr ',; ' '\n\n\n')
  [[ -z "$token" || -z "$chats" ]] && return 0
  for c in $chats; do
    [[ -z "$c" ]] && continue
    curl -s -m 15 -x http://127.0.0.1:18080 "https://api.telegram.org/bot${token}/sendMessage" \
      --data-urlencode "chat_id=$c" --data-urlencode "text=AVATERRA · Связь с Telegram
$1" >/dev/null 2>&1 || true
  done
}

switch_to() {
  local target=$1 port
  [[ "$target" == reserve ]] && port=$RESERVE_PORT || port=$PRIMARY_PORT
  mkdir -p "$DROPIN_DIR"
  cat > "$DROPIN" <<EOF
# Управляется scripts/telegram-egress-failover.sh — активный канал: $target
[Service]
ExecStart=
ExecStart=/usr/local/bin/gost-go -L http://127.0.0.1:18080 -F socks5://127.0.0.1:$port
EOF
  systemctl daemon-reload
  systemctl restart outline-telegram-proxy
  put active "$target"
  put primary_fail 0
  put primary_ok 0
  log "SWITCH → $target (socks :$port)"
}

active=$(get active primary)

if [[ -n "${FORCE:-}" ]]; then
  switch_to "$FORCE"
  exit 0
fi

if probe $PRIMARY_PORT; then p_ok=1; else p_ok=0; fi

if [[ "$active" == primary ]]; then
  if (( p_ok )); then put primary_fail 0; exit 0; fi
  fails=$(( $(get primary_fail) + 1 )); put primary_fail "$fails"
  log "primary fail #$fails"
  if (( fails >= FAIL_TO_SWITCH )); then
    if probe $RESERVE_PORT; then
      switch_to reserve
      sleep 2
      notify "Основной туннель (OpenConnect NL5) не отвечает ${fails} мин — бот и алерты переключены на резерв (xray: NL5b/HEL/NY). Вернёмся автоматически, когда основной оживёт."
    else
      log "reserve тоже мёртв — переключать некуда (почтовый алерт даст /api/cron/telegram-egress)"
    fi
  fi
  exit 0
fi

# active == reserve
if (( p_ok )); then
  oks=$(( $(get primary_ok) + 1 )); put primary_ok "$oks"
  if (( oks >= OK_TO_RETURN )); then
    switch_to primary
    sleep 2
    notify "Основной туннель (OpenConnect NL5) снова работает — вернулись с резерва на основной канал."
  fi
else
  put primary_ok 0
  # Резерв тоже упал, а основной мёртв — просто фиксируем.
  probe $RESERVE_PORT || log "reserve и primary мертвы"
fi
