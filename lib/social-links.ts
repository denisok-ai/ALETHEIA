import { buildStartPayload, type UserLinkCodec } from './telegram-bot/deep-link';

/** Публичные профили AVATERRA в соцсетях (шапка, подвал, контакты). */
export const SOCIAL_LINKS = {
  instagram: 'https://www.instagram.com/avaterrapro/',
  youtube: 'https://www.youtube.com/@AVATERRAPRO',
  telegram: 'https://t.me/+ZTTHAJZfS281OGZi',
  /** Канал школы в MAX (ссылка из описания канала @avaterrapro, 15.10.2026). */
  max: 'https://max.ru/join/35QekpbyJEHfA_vDvFi0kv-RxE8fqzyXV6tF3glfmyQ',
} as const;

export type SocialNetwork = keyof typeof SOCIAL_LINKS;

/** Telegram-бот школы: @AvaterraProBot — ответы о методе, помощь с выбором курса,
 *  а студентам — прогресс и сертификат. Продвигается блоком TelegramPromo. */
export const TELEGRAM_BOT_URL = 'https://t.me/AvaterraProBot';
export const TELEGRAM_BOT_USERNAME = '@AvaterraProBot';

/**
 * Ссылка-приглашение в бота с меткой источника: `t.me/AvaterraProBot?start=s-<src>`.
 *
 * Так человек сам начинает диалог (Telegram запрещает боту писать первым), а бот
 * при нажатии «Начать» сразу заводит лид в CRM с этим источником и получает право
 * отвечать и напоминать. `leadId` связывает диалог с заявкой, оставленной на сайте.
 * `ref` — метка соцсети первого касания (tg-01): бот запишет её в Lead.acqRef.
 * Передавать только если метка известна серверу (cookie av_ref).
 * `userId` + `codec` (серверный userLinkCodec) — привязка к учётке портала: лид получит
 * linkedUserId и сведётся с заказом даже без совпадения email. Собирать такую ссылку
 * можно только на сервере (страница с сессией), клиентским компонентам передавать готовый href.
 */
export function botDeepLink(
  source: string,
  options: { leadId?: number; ref?: string | null; userId?: string | null; codec?: UserLinkCodec } = {}
): string {
  const payload = buildStartPayload(
    { source, leadId: options.leadId, ref: options.ref, userId: options.userId },
    options.codec
  );
  return payload ? `${TELEGRAM_BOT_URL}?start=${payload}` : TELEGRAM_BOT_URL;
}
