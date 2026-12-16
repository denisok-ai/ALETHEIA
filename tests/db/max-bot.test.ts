/**
 * Бот школы в MAX (lib/max-bot): привязка диалога к заявке с сайта, новый лид,
 * оффер на интент покупки, отписка. Сеть MAX, AI и алерты подменены.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { to: unknown; text: string; buttons?: unknown }[] = [];
vi.mock('@/lib/max-bot/api', async (orig) => {
  const real = await orig<typeof import('@/lib/max-bot/api')>();
  return {
    ...real,
    maxSendMessage: vi.fn(async (to: unknown, text: string, buttons?: unknown) => {
      sent.push({ to, text, buttons });
      return { ok: true, mid: 'm1' };
    }),
    maxAnswerCallback: vi.fn(async () => {}),
  };
});
vi.mock('@/lib/telegram-admin-notify', () => ({ notifyAdminsTelegramAsync: vi.fn() }));
vi.mock('@/lib/telegram-bot/ai-answer', () => ({
  tryBotAiAnswer: vi.fn(async () => ({ kind: 'skip', reason: 'unavailable' })),
}));
vi.mock('@/lib/telegram-bot/offer', () => ({
  assignVariant: () => 'A',
  buildOffer: vi.fn(async (_b: string, leadId: number) => ({
    text: '<b>Практикум</b>',
    keyboard: { inline_keyboard: [[{ text: 'Оплатить', url: `https://avaterra-school.ru/go/${leadId}` }]] },
  })),
}));

import { prisma } from '@/lib/db';
import { handleMaxUpdate, adaptForMax } from '@/lib/max-bot/handler';
import { buildMessageBody } from '@/lib/max-bot/api';
import { MAX_BOT_USERNAME_KEY } from '@/lib/max-bot/links';
import { siteLeadMaxUrl, whatsappDraftUrl } from '@/lib/site-lead-intake';
import { buildStartPayload } from '@/lib/telegram-bot/deep-link';
import { userLinkCodec } from '@/lib/telegram-bot/user-link-sign';

const USER = { user_id: 777001, name: 'Мария' };
const CHAT = 555001;

beforeEach(async () => {
  sent.length = 0;
  await prisma.lead.deleteMany({});
  await prisma.systemSetting.deleteMany({ where: { key: MAX_BOT_USERNAME_KEY } });
});
afterAll(async () => {
  await prisma.lead.deleteMany({});
  await prisma.systemSetting.deleteMany({ where: { key: MAX_BOT_USERNAME_KEY } });
  await prisma.$disconnect();
});

describe('ссылка в MAX из заявки', () => {
  it('пока бот не подключён — кнопки MAX нет; после — подписанная ссылка на заявку', async () => {
    expect(await siteLeadMaxUrl(42, 'waitlist_master')).toBeNull();
    await prisma.systemSetting.create({ data: { key: MAX_BOT_USERNAME_KEY, value: 'id123_bot' } });
    const url = await siteLeadMaxUrl(42, 'waitlist_master');
    expect(url).toMatch(/^https:\/\/max\.ru\/id123_bot\?start=avaterra_s-site-waitlist_l-42-[0-9a-f]{10}$/);
  });

  it('черновик WhatsApp: номер нормализуется, текст со ссылкой на бота', () => {
    const url = whatsappDraftUrl('8 (920) 000-00-00', 'Мария', 'waitlist_master', {
      telegramUrl: 'https://t.me/AvaterraProBot?start=x',
      maxUrl: null,
    });
    expect(url?.startsWith('https://wa.me/79200000000?text=')).toBe(true);
    expect(decodeURIComponent(url!.split('text=')[1])).toContain('листе ожидания');
    expect(whatsappDraftUrl('123', 'Мария', 'form', { telegramUrl: 't', maxUrl: null })).toBeNull();
  });
});

describe('бот MAX', () => {
  it('«Начать» по ссылке из заявки привязывает диалог к лиду и учитывает лист ожидания', async () => {
    const lead = await prisma.lead.create({
      data: { name: 'Мария', phone: '+79200000000', status: 'new', source: 'waitlist_master' },
    });
    const payload = buildStartPayload({ source: 'site-waitlist', leadId: lead.id }, userLinkCodec);
    await handleMaxUpdate({ update_type: 'bot_started', timestamp: 1, chat_id: CHAT, user: USER, payload });

    const after = await prisma.lead.findUnique({ where: { id: lead.id } });
    expect(after?.maxChatId).toBe(BigInt(CHAT));
    expect(after?.maxUserId).toBe(BigInt(USER.user_id));
    expect(after?.notes).toContain('MAX-боте по ссылке из заявки');
    expect(sent[0].text).toContain('листе ожидания');
    expect(sent[0].text).toContain('Аватэрра');
    expect(JSON.stringify(sent[0].buttons)).toContain('avaterra:funnel:ready');
    expect(await prisma.lead.count()).toBe(1);
  });

  it('чужая подпись не привязывает диалог к чужой заявке — заводится свой лид', async () => {
    const victim = await prisma.lead.create({ data: { name: 'Чужая', phone: '+79201111111', source: 'form' } });
    await handleMaxUpdate({
      update_type: 'bot_started',
      timestamp: 1,
      chat_id: CHAT,
      user: USER,
      payload: `l-${victim.id}-0000000000`,
    });
    expect((await prisma.lead.findUnique({ where: { id: victim.id } }))?.maxChatId).toBeNull();
    const own = await prisma.lead.findFirst({ where: { maxChatId: BigInt(CHAT) } });
    expect(own?.source).toBe('max_bot');
  });

  it('вопрос о цене — оффер со ссылками на оплату, лид квалифицирован', async () => {
    await handleMaxUpdate({ update_type: 'bot_started', timestamp: 1, chat_id: CHAT, user: USER });
    sent.length = 0;
    await handleMaxUpdate({
      update_type: 'message_created',
      timestamp: 2,
      message: {
        sender: USER,
        recipient: { chat_id: CHAT, chat_type: 'dialog', user_id: null },
        body: { mid: 'x', text: 'Сколько стоит практикум и как оплатить?' },
      },
    });
    const lead = await prisma.lead.findFirst({ where: { maxChatId: BigInt(CHAT) } });
    expect(lead?.status).toBe('qualified');
    expect(lead?.offerSentAt).not.toBeNull();
    expect(lead?.notes).toContain('MAX, клиент: Сколько стоит');
    const offer = sent.find((s) => s.text.includes('Практикум'));
    expect(JSON.stringify(offer?.buttons)).toContain('"type":"link"');
  });

  it('сообщения в канале и от ботов — не воронка', async () => {
    await handleMaxUpdate({
      update_type: 'message_created',
      timestamp: 2,
      message: {
        sender: USER,
        recipient: { chat_id: -100, chat_type: 'channel', user_id: null },
        body: { mid: 'x', text: 'привет' },
      },
    });
    expect(sent).toHaveLength(0);
    expect(await prisma.lead.count()).toBe(0);
  });

  it('остановил бота — отписка', async () => {
    await handleMaxUpdate({ update_type: 'bot_started', timestamp: 1, chat_id: CHAT, user: USER });
    await handleMaxUpdate({ update_type: 'bot_stopped', timestamp: 3, chat_id: CHAT, user: USER });
    const lead = await prisma.lead.findFirst({ where: { maxChatId: BigInt(CHAT) } });
    expect(lead?.unsubscribedAt).not.toBeNull();
  });
});

describe('общий бот: префиксы маршрута avaterra', () => {
  it('payload старта принимается и с префиксом, и без (Oprosly снимает его сам)', async () => {
    const lead = await prisma.lead.create({ data: { name: 'Анна', phone: '+79200000001', source: 'form' } });
    const payload = buildStartPayload({ source: 'site-form', leadId: lead.id }, userLinkCodec);
    await handleMaxUpdate({
      update_type: 'bot_started',
      timestamp: 1,
      chat_id: CHAT,
      user: USER,
      payload: `avaterra_${payload}`,
    });
    expect((await prisma.lead.findUnique({ where: { id: lead.id } }))?.maxChatId).toBe(BigInt(CHAT));
  });

  it('кнопка с префиксом и без — одна и та же реакция', async () => {
    await handleMaxUpdate({ update_type: 'bot_started', timestamp: 1, chat_id: CHAT, user: USER, payload: 'avaterra' });
    for (const p of ['avaterra:funnel:learn', 'funnel:learn']) {
      sent.length = 0;
      await handleMaxUpdate({
        update_type: 'message_callback',
        timestamp: 2,
        callback: { callback_id: 'c1', payload: p, user: USER },
        message: { recipient: { chat_id: CHAT, chat_type: 'dialog' } },
      });
      expect(sent[0]?.text).toContain('подборка');
    }
  });

  it('приветствие подсказывает команду возврата к школе', async () => {
    await handleMaxUpdate({ update_type: 'bot_started', timestamp: 1, chat_id: CHAT, user: USER });
    expect(sent[0].text).toContain('/avaterra');
  });
});

describe('форматы MAX', () => {
  it('клавиатура — вложение inline_keyboard, текст в html', () => {
    const body = buildMessageBody('<b>Привет</b>', [[{ type: 'callback', text: 'Да', payload: 'p' }]]);
    expect(body).toEqual({
      text: '<b>Привет</b>',
      format: 'html',
      attachments: [
        { type: 'inline_keyboard', payload: { buttons: [[{ type: 'callback', text: 'Да', payload: 'p' }]] } },
      ],
    });
  });

  it('указания на меню Telegram убираются из общих текстов', () => {
    expect(adaptForMax('напишите сюда или нажмите «💬 Написать в поддержку» в меню.')).toBe('напишите сюда.');
  });
});
