/**
 * Подключение школы к общему боту MAX «Эхотека: опросы и помощники» (@id9717194959_1_bot,
 * ООО «ЭХОТЕКА»). Подписку бота держит Oprosly и пересылает события школы по маршруту
 * `avaterra` на https://avaterra-school.ru/api/max/webhook (Oprosly/docs/bots/ОБЩИЙ_БОТ_MAX.md).
 *
 * Что делает (идемпотентно):
 *  1. токен общего бота из stdin (если передан) проверяется GET /me и сохраняется зашифрованным
 *     в SystemSetting max_bot_token — им школа САМА отправляет ответы (POST /messages, /answers);
 *  2. секрет маршрута: оставляет имеющийся max_webhook_secret или (--new-secret / первый запуск)
 *     создаёт новый; печатает ЕГО ОДНОЙ строкой «SECRET=<значение>» — обёртка .sh кладёт его
 *     в файл владельцу для MAX_ROUTE_SECRET_AVATERRA в .env Oprosly;
 *  3. --enable: username бота → max_bot_username, на сайте появляется кнопка «Открыть в MAX».
 *     Включать ПОСЛЕ того, как маршрут добавлен в Oprosly, иначе ссылка откроет опросы.
 *
 * НИКОГДА не вызывает POST/DELETE /subscriptions и GET /updates: это отключило бы общий бот от
 * Oprosly (и опросы, и ЭхоСуть, и помощников). По той же причине scripts/max-connect.ts с
 * токеном общего бота запускать только с --chat-id (без long polling).
 */
import crypto from 'node:crypto';
import { prisma } from '../lib/db';
import { encrypt } from '../lib/encrypt';
import { getMe } from '../lib/social/connectors/max';
import { MAX_BOT_USERNAME_KEY, MAX_WEBHOOK_SECRET_KEY } from '../lib/max-bot/links';

async function readStdinToken(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8').trim();
}

async function setSetting(key: string, value: string, category = 'env'): Promise<void> {
  await prisma.systemSetting.upsert({ where: { key }, create: { key, value, category }, update: { value } });
}

async function main(): Promise<number> {
  const args = new Set(process.argv.slice(2));
  const token = await readStdinToken();
  if (token) process.env.MAX_BOT_TOKEN = token; // сначала проверяем, потом сохраняем

  const me = await getMe();
  if (!me.username) {
    console.error('У бота нет username в ответе /me — ссылку max.ru/<username> собрать нельзя.');
    return 1;
  }
  console.error(`Токен рабочий: бот «${me.first_name ?? '—'}» (@${me.username}).`);
  if (token) {
    await setSetting('max_bot_token', encrypt(token));
    console.error('Токен сохранён в настройках (зашифрован).');
  }

  const existing = await prisma.systemSetting.findUnique({ where: { key: MAX_WEBHOOK_SECRET_KEY } });
  let secret = existing?.value?.trim() ?? '';
  if (!secret || args.has('--new-secret')) {
    secret = crypto.randomBytes(32).toString('hex');
    await setSetting(MAX_WEBHOOK_SECRET_KEY, secret);
    console.error('Создан новый секрет маршрута — его нужно вписать в Oprosly (MAX_ROUTE_SECRET_AVATERRA).');
  }

  if (args.has('--enable')) {
    await setSetting(MAX_BOT_USERNAME_KEY, me.username, 'social');
    console.error(`Включено: на сайте кнопка «Открыть в MAX» → https://max.ru/${me.username}?start=avaterra_…`);
  } else {
    console.error('Кнопка на сайте пока выключена: после маршрута в Oprosly запустите с --enable.');
  }
  // Единственная строка в stdout — секрет для Oprosly (обёртка .sh пишет его в файл, не на экран).
  process.stdout.write(`SECRET=${secret}\n`);
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error('Ошибка:', e instanceof Error ? e.message : e);
    process.exit(1);
  });
