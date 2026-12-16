/**
 * Автообработка заявок с сайта (чат на сайте, лист ожидания, форма).
 *
 * Зачем: до 04.12.2026 такая заявка только падала в CRM и в Telegram админу.
 * Человек ничего не получал в ответ, бот не мог написать ему первым, а напоминание
 * о залежавшихся лидах из-за фильтра по null-полю их не видело — клиент уходил.
 *
 * Теперь сразу после заявки:
 *  1. Клиенту — ссылка «Продолжить в Telegram» (deep link с привязкой к заявке:
 *     человек сам открывает диалог, дальше его ведёт воронка бота до оплаты);
 *     её же показывает виджет на сайте.
 *  2. Если оставил почту — письмо-ответ с той же кнопкой.
 *  3. Через сутки без ответа и без Telegram — одно письмо-напоминание
 *     (runSiteLeadEmailFollowup, ежечасный cron telegram-lead-followup).
 *  4. Каждое действие — строкой в заметках лида (CRM в админке), админу —
 *     алерт со ссылкой на карточку и подсказкой следующего шага.
 *
 * Идемпотентность письма-напоминания — по EmailDeliveryLog (module + entityId),
 * без новых колонок в схеме.
 */
import { prisma } from './db';
import { botDeepLink } from './social-links';
import { userLinkCodec } from './telegram-bot/user-link-sign';
import { sendTransactionalEmail } from './email-service';
import { notifyAdminsTelegramAsync } from './telegram-admin-notify';
import { getMaxBotUsername, maxBotDeepLink } from './max-bot/links';
import { buildSiteLeadAckEmail, buildSiteLeadFollowupEmail, type SiteLeadKind } from './email-templates';

export const SITE_LEAD_SOURCES: SiteLeadKind[] = ['web_chat', 'waitlist_master', 'form'];

const SITE = 'https://avaterra-school.ru';
const PRACTICUM_URL = `${SITE}/course/navyki-myshechnogo-testirovaniya`;
const FREE_URL = `${SITE}/services/kod-tela-start`;
export const CRM_LEAD_URL = (id: number) => `${SITE}/portal/admin/crm/leads/${id}`;

export const ACK_MODULE = 'lead-ack' as const;
export const FOLLOWUP_MODULE = 'lead-email-followup' as const;
export const FOLLOWUP_AFTER_MS = 24 * 60 * 60 * 1000;
const FOLLOWUP_MAX_AGE_MS = 10 * 24 * 60 * 60 * 1000;
const FOLLOWUP_MAX_PER_RUN = 20;

const KIND_LABEL: Record<SiteLeadKind, string> = {
  web_chat: 'чат на сайте',
  waitlist_master: 'лист ожидания (мастер)',
  form: 'форма на сайте',
};

/** Источник для deep link: s-site-chat / s-site-waitlist / s-site-form. */
function deepLinkSource(kind: SiteLeadKind): string {
  return kind === 'web_chat' ? 'site-chat' : kind === 'waitlist_master' ? 'site-waitlist' : 'site-form';
}

/** Ссылка в бота с привязкой к заявке — её отдаёт API и кладёт в письма. */
export function siteLeadTelegramUrl(leadId: number, kind: SiteLeadKind): string {
  // Подпись обязательна: неподписанный l-<id> бот не принимает (deep-link.ts).
  return botDeepLink(deepLinkSource(kind), { leadId, codec: userLinkCodec });
}

/** Ссылка в бота MAX с той же привязкой к заявке; null — бот MAX ещё не подключён. */
export async function siteLeadMaxUrl(leadId: number, kind: SiteLeadKind): Promise<string | null> {
  const username = await getMaxBotUsername();
  return username ? maxBotDeepLink(username, deepLinkSource(kind), { leadId, codec: userLinkCodec }) : null;
}

/**
 * wa.me со своим текстом — для менеджера, если человек оставил только телефон и не открыл
 * ни одного бота. Одно нажатие в алерте — и черновик сообщения уже в WhatsApp.
 */
export function whatsappDraftUrl(
  phone: string,
  name: string,
  kind: SiteLeadKind,
  links: { telegramUrl: string; maxUrl: string | null }
): string | null {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('8')) digits = `7${digits.slice(1)}`;
  if (digits.length === 10) digits = `7${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  const who = name.trim() ? `${name.trim()}, здравствуйте!` : 'Здравствуйте!';
  const about =
    kind === 'waitlist_master'
      ? 'Спасибо за заявку на личную работу с мастером — вы в листе ожидания.'
      : 'Спасибо за вопрос на сайте школы «Аватэрра».';
  const chat = links.maxUrl
    ? `Удобнее продолжить в мессенджере — бот школы сразу ответит на вопросы: Telegram ${links.telegramUrl} или MAX ${links.maxUrl}`
    : `Удобнее продолжить в Telegram — бот школы сразу ответит на вопросы: ${links.telegramUrl}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(`${who} ${about} ${chat}`)}`;
}

function mskStamp(d: Date): string {
  return d.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short' });
}

/** Строка в заметки лида (новое сверху) — видна менеджеру в карточке CRM. */
export async function appendLeadNote(leadId: number, line: string, now = new Date()): Promise<void> {
  try {
    const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { notes: true } });
    if (!lead) return;
    const entry = `[${mskStamp(now)}] ${line}`;
    const notes = (lead.notes ? `${entry}\n${lead.notes}` : entry).slice(0, 4000);
    await prisma.lead.update({ where: { id: leadId }, data: { notes } });
  } catch (e) {
    console.error('[site-lead] заметка в CRM:', e);
  }
}

export type SiteLeadIntakeInput = {
  leadId: number;
  kind: SiteLeadKind;
  name: string;
  phone?: string | null;
  email?: string | null;
  question?: string | null;
  /** Повторная заявка того же контакта — письмо-ответ второй раз не шлём. */
  repeat?: boolean;
};

export type SiteLeadIntakeResult = { telegramUrl: string; maxUrl: string | null; ackEmailSent: boolean };

/**
 * Вызывать сразу после создания/обновления лида. Ошибки не пробрасывает:
 * заявка уже сохранена, автообработка — надстройка.
 */
export async function processSiteLead(input: SiteLeadIntakeInput): Promise<SiteLeadIntakeResult> {
  const telegramUrl = siteLeadTelegramUrl(input.leadId, input.kind);
  const maxUrl = await siteLeadMaxUrl(input.leadId, input.kind).catch(() => null);
  let ackEmailSent = false;
  const done: string[] = [
    maxUrl ? 'кнопки Telegram и MAX показаны на сайте' : 'ссылка «Продолжить в Telegram» показана на сайте',
  ];

  const email = input.email?.trim();
  if (email && !input.repeat) {
    try {
      const tpl = buildSiteLeadAckEmail({
        name: input.name,
        kind: input.kind,
        telegramUrl,
        practicumUrl: PRACTICUM_URL,
        freeUrl: FREE_URL,
      });
      const res = await sendTransactionalEmail({
        to: email,
        subject: tpl.subject,
        html: tpl.html,
        context: { module: ACK_MODULE, entityId: String(input.leadId) },
      });
      ackEmailSent = res.ok;
      done.push(res.ok ? 'письмо-ответ отправлено' : `письмо-ответ НЕ ушло (${res.error.slice(0, 80)})`);
    } catch (e) {
      console.error('[site-lead] письмо-ответ:', e);
      done.push('письмо-ответ НЕ ушло (ошибка)');
    }
  }

  await appendLeadNote(
    input.leadId,
    `Автообработка (${KIND_LABEL[input.kind]}${input.repeat ? ', повторно' : ''}): ${done.join('; ')}.` +
      (email ? ' Через сутки без ответа — письмо-напоминание.' : '')
  );

  const hasPhone = Boolean(input.phone && /\d{10,}/.test(input.phone.replace(/\D/g, '')));
  const waUrl =
    hasPhone && input.phone ? whatsappDraftUrl(input.phone, input.name, input.kind, { telegramUrl, maxUrl }) : null;
  const botsName = maxUrl ? 'Telegram или MAX' : 'Telegram';
  const nextStep = hasPhone
    ? `Если человек откроет бота (${botsName}) — дальше его ведёт бот сам. Иначе — одно касание в WhatsApp, черновик со ссылкой на бота готов:`
    : email
      ? 'Следующий шаг: ответить на почту по сути вопроса; напоминание уйдёт само через сутки.'
      : `Следующий шаг: ждём, когда человек откроет бота (${botsName}).`;

  notifyAdminsTelegramAsync('contact_lead', [
    `Источник: ${KIND_LABEL[input.kind]}${input.repeat ? ' (повторно)' : ''}`,
    `Имя: ${input.name}`,
    ...(hasPhone ? [`Телефон: ${input.phone}`] : []),
    ...(email ? [`E-mail: ${email}`] : []),
    ...(input.question ? [`Вопрос: ${input.question.slice(0, 300)}`] : []),
    '',
    `Сделано автоматически: ${done.join('; ')}.`,
    nextStep,
    ...(waUrl ? [waUrl] : []),
    `CRM: ${CRM_LEAD_URL(input.leadId)}`,
  ]);

  return { telegramUrl, maxUrl, ackEmailSent };
}

export type SiteLeadFollowupResult = { candidates: number; sent: number; failed: number; details: string[] };

/**
 * Одно письмо-напоминание через сутки тем, кто оставил почту на сайте, но так и
 * не пришёл в бота и не получил ответа менеджера (статус всё ещё `new`).
 */
export async function runSiteLeadEmailFollowup(
  options: { dryRun?: boolean; now?: Date } = {}
): Promise<SiteLeadFollowupResult> {
  const now = options.now ?? new Date();
  const result: SiteLeadFollowupResult = { candidates: 0, sent: 0, failed: 0, details: [] };

  const leads = await prisma.lead.findMany({
    where: {
      source: { in: SITE_LEAD_SOURCES },
      status: 'new',
      email: { not: null },
      telegramChatId: null,
      maxChatId: null,
      respondedAt: null,
      unsubscribedAt: null,
      createdAt: {
        lte: new Date(now.getTime() - FOLLOWUP_AFTER_MS),
        gte: new Date(now.getTime() - FOLLOWUP_MAX_AGE_MS),
      },
    },
    orderBy: { createdAt: 'asc' },
    take: FOLLOWUP_MAX_PER_RUN * 2,
  });
  if (leads.length === 0) return result;

  const already = await prisma.emailDeliveryLog.findMany({
    where: { module: FOLLOWUP_MODULE, entityId: { in: leads.map((l) => String(l.id)) } },
    select: { entityId: true },
  });
  const skip = new Set(already.map((a) => a.entityId));

  for (const lead of leads) {
    if (result.sent >= FOLLOWUP_MAX_PER_RUN) break;
    if (skip.has(String(lead.id)) || !lead.email) continue;
    const kind = (SITE_LEAD_SOURCES as string[]).includes(lead.source ?? '') ? (lead.source as SiteLeadKind) : 'form';
    result.candidates += 1;

    if (options.dryRun) {
      result.details.push(`лид ${lead.id}: письмо-напоминание готово`);
      continue;
    }

    const tpl = buildSiteLeadFollowupEmail({
      name: lead.name,
      kind,
      telegramUrl: siteLeadTelegramUrl(lead.id, kind),
      practicumUrl: PRACTICUM_URL,
      freeUrl: FREE_URL,
    });
    const res = await sendTransactionalEmail({
      to: lead.email,
      subject: tpl.subject,
      html: tpl.html,
      context: { module: FOLLOWUP_MODULE, entityId: String(lead.id) },
    });
    // Неудачная отправка тоже пишется в лог с этим module — повтора не будет.
    // Это сознательно: одно напоминание, без риска заспамить при сбоях почты.
    if (res.ok) {
      result.sent += 1;
      result.details.push(`лид ${lead.id}: письмо-напоминание отправлено`);
      await appendLeadNote(lead.id, 'Автообработка: письмо-напоминание через сутки отправлено.', now);
    } else {
      result.failed += 1;
      result.details.push(`лид ${lead.id}: письмо-напоминание не ушло (${res.error.slice(0, 60)})`);
      await appendLeadNote(lead.id, `Автообработка: письмо-напоминание НЕ ушло (${res.error.slice(0, 80)}).`, now);
    }
  }
  return result;
}
