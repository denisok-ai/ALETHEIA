/**
 * Включение бота-собеседника школы в MAX (lib/max-bot): клиенты с сайта и из канала
 * ведутся в MAX так же, как в Telegram, без участия человека.
 *
 * Что делает (идемпотентно, можно запускать повторно):
 *  1. токен из stdin (если передан) проверяется GET /me и сохраняется зашифрованным в
 *     SystemSetting max_bot_token (тот же ключ, что у публикатора канала);
 *  2. username бота → SystemSetting max_bot_username: с этого момента сайт показывает
 *     кнопку «Открыть в MAX» с привязкой к заявке;
 *  3. секрет вебхука (новый случайный при каждом запуске) → max_webhook_secret;
 *  4. подписка POST /subscriptions на https://<сайт>/api/max/webhook.
 *
 * Порядок с каналом: scripts/max-connect.sh ловит bot_added long polling'ом, а после
 * подписки на вебхук MAX события long polling'ом не отдаёт — канал подключайте ДО этого скрипта.
 *
 * Запуск с машины владельца: bash scripts/max-bot-setup.sh <файл-с-токеном> [--delete-file]
 * На сервере вручную:        npx tsx --env-file=.env scripts/max-bot-setup.ts < token.txt
 * Выключить бота: удалить max_bot_username (кнопка пропадёт) и отписать вебхук в кабинете MAX.
 */
import crypto from 'node:crypto';
import { prisma } from '../lib/db';
import { encrypt } from '../lib/encrypt';
import { getMe } from '../lib/social/connectors/max';
import { maxSubscribeWebhook } from '../lib/max-bot/api';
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
  const token = await readStdinToken();
  if (token) process.env.MAX_BOT_TOKEN = token; // сначала проверяем, потом сохраняем

  const me = await getMe();
  if (!me.username) {
    console.error('У бота нет username в ответе /me — ссылку max.ru/<username> собрать нельзя.');
    return 1;
  }
  console.log(`Токен рабочий: бот «${me.first_name ?? '—'}» (@${me.username}), id ${me.user_id}.`);
  if (token) {
    await setSetting('max_bot_token', encrypt(token));
    console.log('Токен сохранён в настройках (зашифрован).');
  }

  const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://avaterra.pro').replace(/\/$/, '');
  const url = `${site}/api/max/webhook`;
  const secret = crypto.randomBytes(24).toString('hex');
  await setSetting(MAX_WEBHOOK_SECRET_KEY, secret);
  await maxSubscribeWebhook(url, secret);
  console.log(`Вебхук подписан: ${url}`);

  await setSetting(MAX_BOT_USERNAME_KEY, me.username, 'social');
  console.log(`Готово: на сайте появилась кнопка «Открыть в MAX» → https://max.ru/${me.username}`);
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error('Ошибка:', e instanceof Error ? e.message : e);
    process.exit(1);
  });
