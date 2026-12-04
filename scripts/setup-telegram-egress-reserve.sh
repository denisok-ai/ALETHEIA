#!/usr/bin/env bash
# Установка резервного Telegram-egress (xray) и сторожа автопереключения на проде.
# Запуск НА СЕРВЕРЕ: bash scripts/setup-telegram-egress-reserve.sh (рядом должен лежать telegram-egress-failover.sh)
#
# Требует: /root/.config/vpn-reserve/avaterra-tg-xray-client.json (root, 600) —
# конфиг кладёт проект VPN (ключ avaterra-tg, 04.12.2026). Внутри ключ — файл
# не копируем и в репозиторий не кладём.
#
# НЕ трогает xray.service и sing-box (RU-вход VPN-релея на этом же сервере) —
# резерв работает отдельным unit'ом xray-tg-reserve только на 127.0.0.1:1092.
# Откат: systemctl disable --now xray-tg-reserve; rm /etc/cron.d/telegram-egress-failover;
#        FORCE=primary bash scripts/telegram-egress-failover.sh
set -euo pipefail

CFG=/root/.config/vpn-reserve/avaterra-tg-xray-client.json
[[ -f "$CFG" ]] || { echo "Нет $CFG — ключ выдаёт проект VPN"; exit 1; }

echo "=== 1/4 Проверка конфига ==="
/usr/local/bin/xray run -test -format json -c "$CFG" >/dev/null
echo ok

echo "=== 2/4 Unit xray-tg-reserve (socks 127.0.0.1:1092) ==="
cat > /etc/systemd/system/xray-tg-reserve.service <<EOF
[Unit]
Description=Резервный Telegram-egress: xray SOCKS 127.0.0.1:1092 (VLESS+XHTTP+REALITY, ключ avaterra-tg)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/bin/xray run -format json -c $CFG
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now xray-tg-reserve
sleep 3

echo "=== 3/4 Проба резерва ==="
code=$(curl -s -o /dev/null -m 15 -w '%{http_code}' --socks5-hostname 127.0.0.1:1092 https://api.telegram.org/ || true)
echo "api.telegram.org через :1092 → $code"

echo "=== 4/4 Сторож автопереключения (cron раз в минуту) ==="
install -m 755 "$(dirname "$0")/telegram-egress-failover.sh" /usr/local/bin/telegram-egress-failover.sh
echo '* * * * * root /usr/local/bin/telegram-egress-failover.sh' > /etc/cron.d/telegram-egress-failover
chmod 644 /etc/cron.d/telegram-egress-failover
mkdir -p /var/lib/telegram-egress
[[ -f /var/lib/telegram-egress/active ]] || echo primary > /var/lib/telegram-egress/active
echo "Готово. Лог: /var/log/telegram-egress-failover.log, активный канал: $(cat /var/lib/telegram-egress/active)"
