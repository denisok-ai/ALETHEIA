/**
 * Ссылки в бота школы в MAX: https://max.ru/<username>?start=<payload>.
 *
 * Payload тот же, что у Telegram-бота (lib/telegram-bot/deep-link.ts): s-<источник>,
 * подписанный l-<лид>, ref. Так одна и та же заявка с сайта привязывается к диалогу
 * в любом из двух мессенджеров, а подделать номер чужой заявки нельзя.
 *
 * Бот MAX включён, только когда известен его username: MAX_BOT_USERNAME в окружении
 * или max_bot_username в настройках портала (scripts/max-bot-setup.ts пишет его сам
 * из GET /me). Пока username нет — сайт MAX-кнопку не показывает.
 */
import { buildStartPayload, type UserLinkCodec } from '@/lib/telegram-bot/deep-link';
import { prisma } from '@/lib/db';

export const MAX_BOT_USERNAME_KEY = 'max_bot_username';
/** Секрет вебхука (заголовок x-max-bot-api-secret); пишет scripts/max-bot-setup.ts. */
export const MAX_WEBHOOK_SECRET_KEY = 'max_webhook_secret';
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
  const base = `https://max.ru/${username}`;
  const payload = buildStartPayload({ source, leadId: options.leadId, ref: options.ref }, options.codec);
  return payload ? `${base}?start=${payload}` : base;
}
