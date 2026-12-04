/**
 * Deep link в бота: `t.me/AvaterraProBot?start=<payload>`.
 *
 * Смысл механизма: боту Telegram запрещено писать первым, поэтому диалог всегда
 * начинает человек. Deep link — единственный способ дать ему нажать «Начать» и
 * при этом не потерять, откуда он пришёл и с какой заявкой связан.
 *
 * Формат payload (Telegram допускает A-Z a-z 0-9 _ - и до 64 символов):
 *   s-<source>          — метка источника: s-site-footer, s-blog, s-course-mt…
 *   l-<leadId>-<sig>    — привязка к заявке с сайта, подписанная тем же секретом
 *                         (пространство имён `lead<id>`, не пересекается с учёткой).
 *                         Без подписи (старое `l-<id>`) — игнорируется: иначе, подставив
 *                         номер, можно было привязать свой чат к чужой заявке (04.12.2026)
 *   r<code>             — метка соцсети ?ref= без дефиса: rtg01 = tg-01 (первое касание)
 *   u-<userId>-<sig>    — учётка портала, подписанная секретом (user-link-sign.ts);
 *                         без валидной подписи часть молча игнорируется
 * Части разделяются `_`: `s-site-footer_l-42_rtg01`, `s-portal-student_u-<id>-<sig>`.
 * Payload без `u`- и `r`-частей разбирается ровно как раньше.
 *
 * Подпись вынесена в кодек (UserLinkCodec): этот модуль попадает в клиентский бандл
 * через social-links.ts, поэтому node:crypto и секрет сюда не импортируются.
 */
import { networkForRef } from '../social/refs';

/** Кодек подписи учётки. Серверная реализация — user-link-sign.ts (userLinkCodec). */
export type UserLinkCodec = {
  sign(userId: string): string | null;
  verify(userId: string, sig: string): boolean;
};

export type StartPayload = {
  entrySource?: string;
  leadId?: number;
  /** Метка ?ref= в каноническом виде (tg-01). */
  ref?: string;
  /** Учётка портала — только если подпись проверена кодеком. */
  userId?: string;
};

export type BuildStartParams = {
  source?: string;
  leadId?: number;
  ref?: string | null;
  /** Учётка портала; добавляется, только если кодек смог подписать (есть секрет). */
  userId?: string | null;
};

const MAX_SOURCE_LEN = 32;
/** Лимит Telegram на аргумент /start. */
export const START_PAYLOAD_MAX_LEN = 64;
const USER_PART_RE = /^u-([A-Za-z0-9]{1,40})-([0-9a-f]{10})$/;
const LEAD_PART_RE = /^l-(\d{1,10})-([0-9a-f]{10})$/;
const MAX_LEAD_ID = 2_147_483_647; // Prisma Int (32 бит)

/** Подписываемая строка заявки: отдельное пространство имён от userId (cuid). */
function leadKey(leadId: number): string {
  return `lead${leadId}`;
}

/** Метка source: только строчная латиница, цифры и дефис. */
export function sanitizeSource(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SOURCE_LEN);
}

/** Метка ref в сегмент payload: tg-01 → rtg01. Некорректная метка → null. */
function refSegment(ref: string): string | null {
  // networkForRef проверяет и форму метки, и известный префикс сети (как в cookie).
  if (!networkForRef(ref)) return null;
  return `r${ref.replace('-', '')}`;
}

/**
 * Собрать payload для ссылки. Длиннее 64 символов не отдаём: сначала убираем
 * метку ref (она восстанавливается с первого касания на сайте), затем source.
 * userId и leadId сохраняем — без них бот не свяжет диалог с учёткой и заявкой.
 */
export function buildStartPayload(params: BuildStartParams, codec?: UserLinkCodec): string {
  let source: string | null = null;
  if (params.source) {
    const clean = sanitizeSource(params.source);
    if (clean) source = `s-${clean}`;
  }
  // Заявка — только подписанной: без кодека или секрета привязку не добавляем.
  let lead: string | null = null;
  if (params.leadId && Number.isInteger(params.leadId) && params.leadId > 0 && params.leadId <= MAX_LEAD_ID && codec) {
    const sig = codec.sign(leadKey(params.leadId));
    if (sig) lead = `l-${params.leadId}-${sig}`;
  }
  const ref = params.ref ? refSegment(params.ref) : null;
  let user: string | null = null;
  if (params.userId && codec) {
    const sig = codec.sign(params.userId);
    if (sig) user = `u-${params.userId}-${sig}`;
  }

  const build = (withSource: boolean, withRef: boolean) =>
    [withSource ? source : null, lead, user, withRef ? ref : null].filter((p): p is string => Boolean(p)).join('_');

  let payload = build(true, true);
  if (payload.length > START_PAYLOAD_MAX_LEN) payload = build(true, false);
  if (payload.length > START_PAYLOAD_MAX_LEN) payload = build(false, false);
  return payload;
}

/**
 * Разобрать аргумент `/start <payload>`. Мусор и подделанные части игнорируются,
 * ошибок не бросает. Учётка попадает в результат только при валидной подписи.
 */
export function parseStartPayload(raw?: string | null, codec?: UserLinkCodec): StartPayload {
  const result: StartPayload = {};
  if (!raw) return result;

  for (const part of raw.split('_')) {
    if (part.startsWith('s-')) {
      const source = sanitizeSource(part.slice(2));
      if (source) result.entrySource = source;
      continue;
    }
    if (part.startsWith('l-')) {
      const m = LEAD_PART_RE.exec(part);
      if (!m || !codec) continue;
      const id = Number.parseInt(m[1], 10);
      // Верхняя граница — Prisma Int (32 бит): иначе огромный id ронял бы запрос к БД.
      if (Number.isSafeInteger(id) && id > 0 && id <= MAX_LEAD_ID && codec.verify(leadKey(id), m[2])) {
        result.leadId = id;
      }
      continue;
    }
    if (part.startsWith('u-')) {
      const m = USER_PART_RE.exec(part);
      if (m && codec && codec.verify(m[1], m[2])) result.userId = m[1];
      continue;
    }
    const m = /^r([a-z]{2})(\d{2,3})$/.exec(part);
    if (m) {
      const ref = `${m[1]}-${m[2]}`;
      if (networkForRef(ref)) result.ref = ref;
    }
  }
  return result;
}

/** Есть ли в payload хоть что-то осмысленное (иначе это обычный /start). */
export function hasStartPayload(payload: StartPayload): boolean {
  return Boolean(payload.entrySource || payload.leadId || payload.ref || payload.userId);
}
