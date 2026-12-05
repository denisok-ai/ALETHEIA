/**
 * Журнал вопросов посетителей в чате на сайте.
 *
 * Зачем (05.12.2026): вопросы из виджета нигде не сохранялись — школа не знала,
 * о чём спрашивают потенциальные клиенты, и не могла дописать FAQ, статьи и
 * базу знаний бота. Пишем в AuditLog (как bot_faq_miss), без IP и учётки.
 *
 * Персональные данные: телефоны и email из текста вырезаются до записи; хранение —
 * 90 дней (чистка при каждой записи, дёшево). Ошибки глушим: телеметрия не должна
 * ломать чат.
 */
import { prisma } from '@/lib/db';

export const SITE_CHAT_ACTION = 'site_chat_question';
const ENTITY = 'web_chat';
const MAX_LEN = 400;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/** Вырезать контакты: email, телефоны (10+ цифр с разделителями), @ники. */
export function maskContacts(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.\p{L}{2,}/gu, '[email]')
    .replace(/\+?\d[\d\s()\-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 10 ? '[телефон]' : m))
    .replace(/(^|\s)@[A-Za-z0-9_]{4,}/g, '$1[ник]');
}

export async function logSiteChatQuestion(question: string): Promise<void> {
  const text = maskContacts(question.replace(/\s+/g, ' ').trim());
  if (text.length < 5) return;
  try {
    await prisma.auditLog.create({
      data: { action: SITE_CHAT_ACTION, entity: ENTITY, diff: text.slice(0, MAX_LEN) },
    });
    await prisma.auditLog.deleteMany({
      where: { action: SITE_CHAT_ACTION, createdAt: { lt: new Date(Date.now() - RETENTION_MS) } },
    });
  } catch (e) {
    console.error('[site-chat] запись вопроса не удалась:', e);
  }
}

/** Сводка за период — для еженедельного дайджеста. */
export async function fetchSiteChatQuestions(since: Date, limit = 8): Promise<{ count: number; recent: string[] }> {
  try {
    const [count, rows] = await Promise.all([
      prisma.auditLog.count({ where: { action: SITE_CHAT_ACTION, createdAt: { gte: since } } }),
      prisma.auditLog.findMany({
        where: { action: SITE_CHAT_ACTION, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { diff: true },
      }),
    ]);
    return { count, recent: rows.map((r) => r.diff ?? '').filter(Boolean) };
  } catch (e) {
    console.error('[site-chat] чтение вопросов не удалось:', e);
    return { count: 0, recent: [] };
  }
}
