/**
 * Автообработка заявок с сайта (lib/site-lead-intake.ts) на изолированной sqlite.
 * Почта в тестах не настроена — отправка падает, но попытка пишется в
 * EmailDeliveryLog; на этом и держится инвариант «одно напоминание на лид».
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import {
  processSiteLead,
  runSiteLeadEmailFollowup,
  siteLeadTelegramUrl,
  FOLLOWUP_MODULE,
} from '@/lib/site-lead-intake';
import { parseStartPayload } from '@/lib/telegram-bot/deep-link';
import { userLinkCodec } from '@/lib/telegram-bot/user-link-sign';

const H = 3600 * 1000;

async function makeLead(
  data: Partial<{ source: string; email: string | null; createdAt: Date; telegramChatId: bigint; status: string }>
) {
  return prisma.lead.create({
    data: {
      name: 'Анна',
      phone: 'нет (только e-mail)',
      email: 'anna@example.com',
      status: 'new',
      source: 'web_chat',
      ...data,
    },
  });
}

beforeEach(async () => {
  await prisma.emailDeliveryLog.deleteMany({});
  await prisma.lead.deleteMany({});
});
afterAll(async () => {
  await prisma.emailDeliveryLog.deleteMany({});
  await prisma.lead.deleteMany({});
  await prisma.$disconnect();
});

describe('ссылка в бота из заявки', () => {
  it('deep link несёт подписанный id лида и источник — бот привяжет диалог к заявке', () => {
    expect(siteLeadTelegramUrl(42, 'waitlist_master')).toMatch(/l-42-[0-9a-f]{10}/);
    const url = siteLeadTelegramUrl(42, 'waitlist_master');
    expect(url.startsWith('https://t.me/AvaterraProBot?start=')).toBe(true);
    const payload = parseStartPayload(url.split('start=')[1], userLinkCodec);
    expect(payload.leadId).toBe(42);
    expect(payload.entrySource).toBe('site-waitlist');
  });
});

describe('processSiteLead', () => {
  it('пишет заметку в CRM и возвращает ссылку в Telegram', async () => {
    const lead = await makeLead({});
    const r = await processSiteLead({ leadId: lead.id, kind: 'web_chat', name: 'Анна', email: 'anna@example.com' });
    expect(r.telegramUrl).toContain(`l-${lead.id}`);
    const after = await prisma.lead.findUnique({ where: { id: lead.id } });
    expect(after?.notes).toMatch(/Автообработка \(чат на сайте\)/);
    expect(await prisma.emailDeliveryLog.count({ where: { module: 'lead-ack', entityId: String(lead.id) } })).toBe(1);
  });

  it('повторная заявка того же контакта письмо-ответ второй раз не шлёт', async () => {
    const lead = await makeLead({});
    await processSiteLead({ leadId: lead.id, kind: 'web_chat', name: 'Анна', email: 'anna@example.com', repeat: true });
    expect(await prisma.emailDeliveryLog.count({ where: { module: 'lead-ack' } })).toBe(0);
  });
});

describe('runSiteLeadEmailFollowup', () => {
  it('одно напоминание через сутки; свежие, бот-лиды и пришедшие в Telegram — не трогаются', async () => {
    const now = new Date();
    const due = await makeLead({ createdAt: new Date(now.getTime() - 25 * H) });
    await makeLead({ createdAt: new Date(now.getTime() - 2 * H) }); // свежий
    await makeLead({ createdAt: new Date(now.getTime() - 25 * H), source: 'telegram_bot' });
    await makeLead({ createdAt: new Date(now.getTime() - 25 * H), telegramChatId: BigInt(777) });
    await makeLead({ createdAt: new Date(now.getTime() - 25 * H), status: 'contacted' });
    await makeLead({ createdAt: new Date(now.getTime() - 25 * H), email: null });

    const first = await runSiteLeadEmailFollowup({ now });
    expect(first.candidates).toBe(1);
    const logs = await prisma.emailDeliveryLog.findMany({ where: { module: FOLLOWUP_MODULE } });
    expect(logs.map((l) => l.entityId)).toEqual([String(due.id)]);

    const second = await runSiteLeadEmailFollowup({ now: new Date(now.getTime() + H) });
    expect(second.candidates).toBe(0);
    expect(await prisma.emailDeliveryLog.count({ where: { module: FOLLOWUP_MODULE } })).toBe(1);
  });
});
