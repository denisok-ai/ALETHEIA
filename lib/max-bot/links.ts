/**
 * Ссылки в бота школы в MAX.
 *
 * Школа работает внутри общего бота ООО «ЭХОТЕКА» «Эхотека: опросы и помощники»
 * (@id9717194959_1_bot): у организации в MAX не больше 5 ботов. Подписку бота держит Oprosly
 * и пересылает нам события по префиксу (Oprosly/docs/bots/ОБЩИЙ_БОТ_MAX.md, маршрут `avaterra`):
 *  - диплинк https://max.ru/<бот>?start=avaterra_<payload> → bot_started с payload без префикса;
 *  - кнопка с payload «avaterra:<значение>» → message_callback со значением без префикса;
 *  - команда /avaterra или выбор «Аватэрра» в /menu → bot_started без payload;
 *  - дальше свободный текст человека идёт нам, пока он не выберет другой сервис.
 * Payload после префикса — тот же, что у Telegram-бота (s-<источник>, подписанный l-<лид>, ref),
 * поэтому заявка с сайта привязывается к диалогу в любом мессенджере, а чужую подделать нельзя.
 * Лимит payload в MAX — 128 символов; наш с префиксом ~45.
 *
 * Кнопка «Открыть в MAX» на сайте появляется, только когда задан username бота
 * (MAX_BOT_USERNAME или max_bot_username в настройках; пишет scripts/max-bot-setup.ts).
 */
import { buildStartPayload, type UserLinkCodec } from '@/lib/telegram-bot/deep-link';
import { prisma } from '@/lib/db';

export const MAX_BOT_USERNAME_KEY = 'max_bot_username';
/** Секрет заголовка x-max-bot-api-secret, с которым Oprosly пересылает нам события (MAX_ROUTE_SECRET_AVATERRA). */
export const MAX_WEBHOOK_SECRET_KEY = 'max_webhook_secret';
/** Ключ маршрута школы в общем боте: префикс диплинков (avaterra_) и кнопок (avaterra:). */
export const MAX_ROUTE_KEY = 'avaterra';
const USERNAME_RE = /^[A-Za-z0-9_]{3,64}$/;

export async function getMaxBotUsername(): Promise<string | null> {
  const fromEnv = process.env.MAX_BOT_USERNAME?.trim();
  if (fromEnv && USERNAME_RE.test(fromEnv)) return fromEnv;
  try {
    const row = await prisma.systemSetting.findUnique({ where: { key: MAX_BOT_USERNAME_KEY } });
    const v = row?.value?.trim();
    return v && USERNAME_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function maxBotDeepLink(
  username: string,
  source: string,
  options: { leadId?: number; ref?: string | null; codec?: UserLinkCodec } = {}
): string {
  const payload = buildStartPayload({ source, leadId: options.leadId, ref: options.ref }, options.codec);
  return `https://max.ru/${username}?start=${MAX_ROUTE_KEY}${payload ? `_${payload}` : ''}`;
}

/** Payload старта без префикса маршрута: Oprosly его снимает, но принимаем и с ним. */
export function stripStartPrefix(payload: string | null | undefined): string {
  const p = (payload ?? '').trim();
  if (p === MAX_ROUTE_KEY) return '';
  return p.startsWith(`${MAX_ROUTE_KEY}_`) ? p.slice(MAX_ROUTE_KEY.length + 1) : p;
}

/** Payload кнопки школы: с префиксом — тогда старая кнопка сработает, даже если человек переключился на другой сервис. */
export function routeCallback(value: string): string {
  return `${MAX_ROUTE_KEY}:${value}`;
}

export function stripCallbackPrefix(payload: string | null | undefined): string {
  const p = payload ?? '';
  return p.startsWith(`${MAX_ROUTE_KEY}:`) ? p.slice(MAX_ROUTE_KEY.length + 1) : p;
}
