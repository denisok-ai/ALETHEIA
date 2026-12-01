/**
 * Подпись учётки портала в deep link бота: часть payload `u-<userId>-<sig>`.
 *
 * sig = первые 10 hex-символов HMAC-SHA256(NEXTAUTH_SECRET, 'tg-link:' + userId).
 * Только hex: base64url содержит `_`, а `_` — разделитель частей payload.
 *
 * Серверный модуль (node:crypto и секрет). Клиентские модули его не импортируют:
 * deep-link.ts и social-links.ts получают кодек параметром. Без секрета не подписываем
 * и не принимаем: ссылка без привязки к учётке — штатный сценарий.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { UserLinkCodec } from './deep-link';

const SIG_LEN = 10;
const USER_ID_RE = /^[A-Za-z0-9]{1,40}$/;

function getSecret(): string | null {
  const secret = process.env.NEXTAUTH_SECRET?.trim();
  return secret ? secret : null;
}

function digest(secret: string, userId: string): string {
  return createHmac('sha256', secret).update(`tg-link:${userId}`).digest('hex').slice(0, SIG_LEN);
}

/** Подпись для userId; null — нет секрета или userId не в допустимом виде. */
export function signUserLink(userId: string): string | null {
  const secret = getSecret();
  if (!secret || !USER_ID_RE.test(userId)) return null;
  return digest(secret, userId);
}

/** Проверка подписи. Подделка, чужой userId или отсутствие секрета дают false. */
export function verifyUserLink(userId: string, sig: string): boolean {
  const secret = getSecret();
  if (!secret || !USER_ID_RE.test(userId) || sig.length !== SIG_LEN) return false;
  const expected = Buffer.from(digest(secret, userId));
  const given = Buffer.from(sig);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Кодек для передачи в buildStartPayload / parseStartPayload (только на сервере). */
export const userLinkCodec: UserLinkCodec = {
  sign: signUserLink,
  verify: verifyUserLink,
};
