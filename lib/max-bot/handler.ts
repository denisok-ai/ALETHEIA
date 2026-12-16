/**
 * Бот школы в MAX: ведёт клиента так же, как Telegram-бот (lib/telegram-bot/funnel.ts),
 * без участия человека.
 *
 *  - bot_started (человек нажал «Начать», в т.ч. по ссылке с сайта ?start=s-…_l-<лид>-<подпись>):
 *    привязываем диалог к заявке или заводим лид, приветствие + три варианта кнопками.
 *  - message_callback (кнопка): ответ по выбранному варианту воронки.
 *  - message_created (текст в личке): FAQ → AI по базе знаний → «передал команде»;
 *    вопрос про цену/оплату/запись — сразу оффер со ссылками на оплату (тот же buildOffer,
 *    те же подписанные ссылки с отметкой перехода).
 *  - bot_stopped: человек остановил бота — отписка, авторассылки прекращаются.
 *
 * Бот общий — «Эхотека: опросы и помощники» (@id9717194959_1_bot, ООО «ЭХОТЕКА»): события школы
 * пересылает Oprosly по маршруту `avaterra` (lib/max-bot/links.ts). Поэтому кнопки — с префиксом
 * «avaterra:», команды /menu, /oprosly, /opros* не используем, группы до нас не доходят.
 *
 * Каждое сообщение — в заметки лида (CRM), админу — алерт в Telegram, как у Telegram-бота.
 * Тексты и правила (без «лечим», «Аватэрра» кириллицей) — общие с Telegram-ботом.
 */
import { prisma } from '@/lib/db';
import { notifyAdminsTelegramAsync } from '@/lib/telegram-admin-notify';
import { parseStartPayload } from '@/lib/telegram-bot/deep-link';
import { userLinkCodec } from '@/lib/telegram-bot/user-link-sign';
import { matchFaqAnswer } from '@/lib/telegram-bot/faq-match';
import { tryBotAiAnswer } from '@/lib/telegram-bot/ai-answer';
import { detectBuyIntent, describeBuyIntent, type BuyIntent } from '@/lib/telegram-bot/buy-intent';
import { detectAudience, AUDIENCE_LABEL } from '@/lib/telegram-bot/audience';
import { assignVariant, buildOffer, type OfferVariant } from '@/lib/telegram-bot/offer';
import {
  FUNNEL_CHOICE_LABELS,
  FUNNEL_RESPONSES,
  FUNNEL_THANKS_AFTER_FREEFORM,
  formatFaqAutoAnswer,
  type FunnelChoice,
} from '@/lib/telegram-bot/funnel';
import { appendLeadNote, CRM_LEAD_URL } from '@/lib/site-lead-intake';
import { WAITLIST_NOTE } from '@/lib/bot-texts';
import { maxAnswerCallback, maxSendMessage, type MaxButton } from './api';
import { routeCallback, stripCallbackPrefix, stripStartPrefix } from './links';

// ── Типы входящих событий (подмножество Update из @maxhub/max-bot-api 1.1.0) ──

export type MaxUser = {
  user_id: number;
  name?: string;
  first_name?: string;
  last_name?: string | null;
  username?: string | null;
  is_bot?: boolean;
};

export type MaxUpdate =
  | { update_type: 'bot_started'; timestamp: number; chat_id: number; user: MaxUser; payload?: string | null }
  | { update_type: 'bot_stopped'; timestamp: number; chat_id: number; user: MaxUser }
  | {
      update_type: 'message_created';
      timestamp: number;
      message: {
        sender?: MaxUser | null;
        recipient: { chat_id: number | null; chat_type: string; user_id: number | null };
        body: { mid: string; text: string | null };
      };
    }
  | {
      update_type: 'message_callback';
      timestamp: number;
      callback: { callback_id: string; payload?: string; user: MaxUser };
      message?: { recipient: { chat_id: number | null; chat_type: string } } | null;
    }
  | { update_type: string; timestamp?: number };

const SITE = 'https://avaterra-school.ru';
const OFFER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const OFFER_HARD_FLOOR_MS = 60 * 60 * 1000;

export const MAX_WELCOME_TEXT =
  'Здравствуйте! Это бот школы мышечного тестирования «Аватэрра».\n\n' +
  'Помогу понять, что вам сейчас ближе: освоить подход в практикуме «Тело знает всё», ' +
  'начать с бесплатного «Первого теста» или просто разобраться с вопросами.\n\n' +
  'Выберите вариант кнопкой или напишите вопрос своими словами. ' +
  'Этот бот обслуживает несколько сервисов: вернуться к школе — команда /avaterra.';

export const MAX_WELCOME_FROM_SITE = 'Вижу вашу заявку с сайта — продолжим здесь, так быстрее. ';

function userName(u: MaxUser | null | undefined): string {
  if (!u) return 'Гость MAX';
  const n = u.name ?? [u.first_name, u.last_name].filter(Boolean).join(' ');
  return (n || 'Гость MAX').slice(0, 200);
}

/** Тексты воронки общие с Telegram, кроме указаний на меню Telegram-бота. */
export function adaptForMax(text: string): string {
  return text
    .replace(/ или нажмите «💬 Написать в поддержку» в меню/g, '')
    .replace(/«💬 Написать в поддержку»/g, 'просто напишите сюда');
}

export function funnelButtons(): MaxButton[][] {
  return (Object.keys(FUNNEL_CHOICE_LABELS) as FunnelChoice[]).map((key) => [
    { type: 'callback', text: FUNNEL_CHOICE_LABELS[key], payload: routeCallback(`funnel:${key}`) },
  ]);
}

/** Кнопки оффера Telegram ({text,url}) → link-кнопки MAX. */
export function toMaxLinkButtons(rows: { text: string; url: string }[][]): MaxButton[][] {
  return rows.map((row) => row.map((b) => ({ type: 'link' as const, text: b.text, url: b.url })));
}

// ── Лид в CRM ──

type LeadRow = {
  id: number;
  name: string;
  unsubscribedAt: Date | null;
  offerSentAt: Date | null;
  offerVariant: string | null;
  audience: string | null;
  source: string | null;
  respondedAt: Date | null;
};
const LEAD_SELECT = {
  id: true,
  name: true,
  unsubscribedAt: true,
  offerSentAt: true,
  offerVariant: true,
  audience: true,
  source: true,
  respondedAt: true,
} as const;

async function findLeadByChat(chatId: number): Promise<LeadRow | null> {
  return prisma.lead.findFirst({
    where: { maxChatId: BigInt(chatId) },
    orderBy: { createdAt: 'desc' },
    select: LEAD_SELECT,
  });
}

/**
 * Привязать диалог к заявке с сайта (подписанный leadId) или найти/завести лид бота MAX.
 * Возвращает лид и признак «пришёл из заявки».
 */
export async function upsertMaxLead(params: {
  chatId: number;
  user: MaxUser;
  bindLeadId?: number;
  entrySource?: string;
  acqRef?: string | null;
}): Promise<{ lead: LeadRow; fromSiteLead: boolean; created: boolean }> {
  const chat = BigInt(params.chatId);
  const userId = BigInt(params.user.user_id);
  if (params.bindLeadId) {
    const bound = await prisma.lead.findUnique({ where: { id: params.bindLeadId }, select: LEAD_SELECT });
    if (bound) {
      await prisma.lead.update({
        where: { id: bound.id },
        data: { maxChatId: chat, maxUserId: userId, lastBotMessageAt: new Date() },
      });
      return { lead: bound, fromSiteLead: true, created: false };
    }
  }
  const existing = await findLeadByChat(params.chatId);
  if (existing) return { lead: existing, fromSiteLead: false, created: false };
  const lead = await prisma.lead.create({
    data: {
      name: userName(params.user),
      phone: '',
      source: 'max_bot',
      status: 'new',
      maxChatId: chat,
      maxUserId: userId,
      entrySource: params.entrySource ?? null,
      acqRef: params.acqRef ?? null,
      message: 'Начал диалог с ботом школы в MAX.',
      lastBotMessageAt: new Date(),
    },
    select: LEAD_SELECT,
  });
  return { lead, fromSiteLead: false, created: true };
}

async function send(chatId: number, leadId: number | null, text: string, buttons?: MaxButton[][]): Promise<boolean> {
  const res = await maxSendMessage({ chatId }, text, buttons);
  if (!res.ok) console.error('[max-bot] отправка:', res.error);
  if (res.ok && leadId) {
    await prisma.lead.update({ where: { id: leadId }, data: { lastBotMessageAt: new Date() } }).catch(() => {});
  }
  return res.ok;
}

function crmLine(leadId: number): string {
  return `CRM: ${CRM_LEAD_URL(leadId)}`;
}

// ── Оффер ──

export async function sendMaxOffer(
  chatId: number,
  lead: LeadRow,
  opts: { intent?: BuyIntent | null; force?: boolean } = {}
): Promise<boolean> {
  if (lead.unsubscribedAt) return false;
  if (lead.offerSentAt) {
    const since = Date.now() - lead.offerSentAt.getTime();
    if (since < (opts.force ? OFFER_HARD_FLOOR_MS : OFFER_COOLDOWN_MS)) return false;
  }
  const variant = (lead.offerVariant as OfferVariant | null) ?? assignVariant(lead.id);
  const offer = await buildOffer(SITE, lead.id, variant, opts.intent, lead.audience as never);
  if (!offer) return false;
  const ok = await send(chatId, lead.id, offer.text, toMaxLinkButtons(offer.keyboard.inline_keyboard));
  if (ok) {
    await prisma.lead.update({ where: { id: lead.id }, data: { offerSentAt: new Date(), offerVariant: variant } });
    await appendLeadNote(lead.id, 'MAX-бот: отправлен оффер со ссылками на оплату.');
  }
  return ok;
}

// ── Обработчики ──

async function onStarted(u: Extract<MaxUpdate, { update_type: 'bot_started' }>): Promise<void> {
  const payload = parseStartPayload(stripStartPrefix(u.payload) || undefined, userLinkCodec);
  const { lead, fromSiteLead, created } = await upsertMaxLead({
    chatId: u.chat_id,
    user: u.user,
    bindLeadId: payload.leadId,
    entrySource: payload.entrySource,
    acqRef: payload.ref ?? null,
  });
  const waitlist = lead.source === 'waitlist_master';
  const text = (fromSiteLead ? MAX_WELCOME_FROM_SITE : '') + (waitlist ? WAITLIST_NOTE : '') + MAX_WELCOME_TEXT;
  await send(u.chat_id, lead.id, text, funnelButtons());
  await appendLeadNote(
    lead.id,
    fromSiteLead
      ? 'Открыл диалог в MAX-боте по ссылке из заявки — дальше ведёт воронка бота.'
      : 'Начал диалог в MAX-боте.'
  );
  if (created || fromSiteLead) {
    notifyAdminsTelegramAsync('contact_lead', [
      fromSiteLead ? 'Клиент с сайта открыл диалог в MAX-боте.' : 'Новый лид из MAX-бота.',
      `Имя: ${userName(u.user)}`,
      ...(payload.entrySource ? [`Источник: ${payload.entrySource}`] : []),
      crmLine(lead.id),
      'Дальше ведёт бот: ответы, оффер, ссылка на оплату.',
    ]);
  }
}

async function onCallback(u: Extract<MaxUpdate, { update_type: 'message_callback' }>): Promise<void> {
  await maxAnswerCallback(u.callback.callback_id);
  const chatId = u.message?.recipient.chat_id;
  if (!chatId) return;
  const data = stripCallbackPrefix(u.callback.payload);
  const { lead } = await upsertMaxLead({ chatId, user: u.callback.user });
  if (!data.startsWith('funnel:')) return;
  const key = data.slice('funnel:'.length) as FunnelChoice;
  const step = FUNNEL_RESPONSES[key];
  if (!step) return;
  await send(chatId, lead.id, adaptForMax(step.text), step.notifyAdmin ? undefined : funnelButtons());
  await prisma.lead.update({
    where: { id: lead.id },
    data: { funnelSegment: step.segment, respondedAt: lead.respondedAt ?? new Date() },
  });
  await appendLeadNote(lead.id, `MAX-бот: выбрал «${FUNNEL_CHOICE_LABELS[key]}».`);
  if (step.segment === 'hot') {
    await prisma.lead.update({
      where: { id: lead.id },
      data: { status: 'qualified', qualifiedAt: new Date(), qualifyReason: 'MAX: готов обсудить участие' },
    });
    await sendMaxOffer(chatId, lead, { force: true });
  }
  if (step.notifyAdmin) {
    notifyAdminsTelegramAsync('contact_lead', [
      `Лид из MAX-бота (${step.segment === 'hot' ? 'горячий' : 'тёплый'}).`,
      `Выбор: ${FUNNEL_CHOICE_LABELS[key]}`,
      `Имя: ${userName(u.callback.user)}`,
      crmLine(lead.id),
    ]);
  }
}

async function onMessage(u: Extract<MaxUpdate, { update_type: 'message_created' }>): Promise<void> {
  const m = u.message;
  // Только личный диалог с человеком: каналы и группы — не воронка.
  if (m.recipient.chat_type !== 'dialog' || !m.recipient.chat_id || !m.sender || m.sender.is_bot) return;
  const chatId = m.recipient.chat_id;
  const text = (m.body.text ?? '').trim();
  if (!text) return;

  if (/^\/start\b/i.test(text)) {
    await onStarted({
      update_type: 'bot_started',
      timestamp: u.timestamp,
      chat_id: chatId,
      user: m.sender,
      payload: text.split(/\s+/)[1] ?? null,
    });
    return;
  }

  const { lead } = await upsertMaxLead({ chatId, user: m.sender });
  await appendLeadNote(lead.id, `MAX, клиент: ${text.slice(0, 500)}`);
  await prisma.lead.update({ where: { id: lead.id }, data: { respondedAt: lead.respondedAt ?? new Date() } });

  let answerSource: string;
  const faq = matchFaqAnswer(text);
  if (faq) {
    await send(chatId, lead.id, formatFaqAutoAnswer(faq.question, faq.answer));
    answerSource = `Бот ответил из FAQ: «${faq.question}»`;
  } else {
    // Память диалога AI — по chatId; у MAX свой диапазон, отделяем знаком минус.
    const ai = await tryBotAiAnswer(-Math.abs(chatId), text);
    if (ai.kind === 'answer') {
      await send(chatId, lead.id, ai.text);
      answerSource = 'Бот ответил AI по базе знаний.';
    } else {
      await send(chatId, lead.id, FUNNEL_THANKS_AFTER_FREEFORM);
      answerSource = 'Готового ответа не нашлось — нужен ответ человека.';
    }
  }

  const audience = detectAudience(text);
  if (audience && !lead.audience) await prisma.lead.update({ where: { id: lead.id }, data: { audience } });

  const intent = detectBuyIntent(text);
  if (intent) {
    await prisma.lead.update({
      where: { id: lead.id },
      data: {
        status: 'qualified',
        qualifiedAt: new Date(),
        qualifyReason: `MAX: интент покупки (${describeBuyIntent(intent)})`,
        buyIntentAt: new Date(),
      },
    });
    await sendMaxOffer(chatId, { ...lead, audience: audience ?? lead.audience }, { intent, force: true });
  }

  notifyAdminsTelegramAsync('contact_lead', [
    'Сообщение в MAX-боте.',
    `От: ${userName(m.sender)}`,
    crmLine(lead.id),
    answerSource,
    ...(intent ? [`🔥 Интент покупки: ${describeBuyIntent(intent)}`] : []),
    ...(audience ? [`Запрос: ${AUDIENCE_LABEL[audience]}`] : []),
    '',
    text.slice(0, 500),
  ]);
}

async function onStopped(u: Extract<MaxUpdate, { update_type: 'bot_stopped' }>): Promise<void> {
  const lead = await findLeadByChat(u.chat_id);
  if (!lead) return;
  await prisma.lead.update({ where: { id: lead.id }, data: { unsubscribedAt: new Date() } });
  await appendLeadNote(lead.id, 'Остановил MAX-бота — авторассылки прекращены.');
}

export async function handleMaxUpdate(update: MaxUpdate): Promise<void> {
  switch (update.update_type) {
    case 'bot_started':
      return onStarted(update as Extract<MaxUpdate, { update_type: 'bot_started' }>);
    case 'message_callback':
      return onCallback(update as Extract<MaxUpdate, { update_type: 'message_callback' }>);
    case 'message_created':
      return onMessage(update as Extract<MaxUpdate, { update_type: 'message_created' }>);
    case 'bot_stopped':
      return onStopped(update as Extract<MaxUpdate, { update_type: 'bot_stopped' }>);
    default:
      return;
  }
}
