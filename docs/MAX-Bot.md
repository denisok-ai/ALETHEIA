# Бот школы в MAX — подключение к общему боту «Эхотека»

Школа ведёт клиентов в MAX внутри общего бота ООО «ЭХОТЕКА» **«Эхотека: опросы и помощники»** (`@id9717194959_1_bot`). Свой бот завести нельзя: у организации в MAX не больше 5 ботов, все слоты заняты. Подписку бота держит Oprosly и пересылает события сервисам по префиксам — так уже работают OpusData и ЭхоСуть (`Oprosly/docs/bots/ОБЩИЙ_БОТ_MAX.md`). Код маршрутизатора в Oprosly универсальный: школа добавляется только настройками.

## Как это работает

| Что делает человек | Что происходит |
|---|---|
| Нажимает «Открыть в MAX» после заявки на сайте: `https://max.ru/id9717194959_1_bot?start=avaterra_s-site-waitlist_l-<лид>-<подпись>` | Oprosly снимает `avaterra_` и пересылает `bot_started` на `https://avaterra-school.ru/api/max/webhook`; бот школы привязывает диалог к заявке и ведёт воронку |
| Пишет текст | Пока человек не выбрал другой сервис в `/menu` — текст приходит школе: FAQ → AI → оффер со ссылкой на оплату |
| Нажимает кнопку школы (`avaterra:funnel:…`) | Приходит школе, даже если человек успел переключиться |
| `/avaterra` или «Аватэрра» в `/menu` | Школа получает «открытие бота» и здоровается заново |

Код школы: `lib/max-bot/` (`links.ts` — префиксы, `handler.ts` — воронка, `api.ts` — отправка), вебхук `app/api/max/webhook/route.ts`.

## Включение (по шагам)

1. **Токен общего бота и секрет маршрута → прод школы** (с машины владельца):
   ```bash
   bash scripts/max-bot-setup.sh --token-from ~/.secrets/opusdata-bots.env
   ```
   Берётся строка `MAX_BOT_TOKEN=` (по `ОБЩИЙ_БОТ_MAX.md` это токен общего бота). Секрет маршрута сохраняется в `~/.secrets/avaterra-max-route.secret`. Кнопка на сайте пока выключена.
2. **Oprosly — маршрут** (сервер Oprosly, `.env` API; дописать к прежнему значению `MAX_ROUTES` через запятую, прежние маршруты не трогать):
   ```bash
   MAX_ROUTES=<прежние>,avaterra=https://avaterra-school.ru/api/max/webhook
   MAX_ROUTE_LABEL_AVATERRA=Школа «Аватэрра»
   MAX_ROUTE_SECRET_AVATERRA=<содержимое ~/.secrets/avaterra-max-route.secret>
   ```
   Перезапустить API Oprosly. Проверка: `curl -s -o /dev/null -w '%{http_code}' -X POST https://avaterra-school.ru/api/max/webhook -H 'x-max-bot-api-secret: wrong' -d '{}'` → `401`.
3. **Проверка в MAX**: открыть `https://max.ru/id9717194959_1_bot?start=avaterra` → приветствие школы с тремя кнопками; `/menu` → среди сервисов «Школа «Аватэрра»».
4. **Кнопка на сайте**:
   ```bash
   bash scripts/max-bot-setup.sh --enable
   ```
   С этого момента после заявки на сайте видны обе кнопки — Telegram и MAX.

Откат: удалить `avaterra=…` из `MAX_ROUTES` в Oprosly; на проде школы удалить `max_bot_username` (кнопка пропадёт).

## Нельзя

- С токеном общего бота вызывать `POST/DELETE /subscriptions` и `GET /updates` — общий бот отключится от Oprosly (опросы, помощники, ЭхоСуть). `scripts/max-connect.ts` в этом режиме работает только с `--chat-id`.
- Использовать команды `/menu`, `/services`, `/oprosly`, `/opusdata`, `/opros*` и payload кнопок, начинающийся с `{"command"`, `c:` или `route:` — их перехватывает маршрутизатор.
- Группы и каналы маршрутизатор школе не пересылает; бот школы отвечает только в личном диалоге.
