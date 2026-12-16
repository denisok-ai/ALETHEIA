/**
 * Второй этап напоминаний ученикам: открыл курс, но застрял.
 *
 * Зачем (ревизия 05.12.2026): ни один ученик не закончил ни одного курса; трое из
 * четырёх покупателей практикума не заходили по 2,5–3,5 месяца. Первый этап
 * (lib/enrollment-nudge.ts) ловит только «записался и не открыл» в первую неделю —
 * открывших и бросивших не трогал никто. Недоучившийся ученик не получает
 * результата, не рекомендует школу и не покупает следующий шаг.
 *
 * Правила:
 * - кандидат — открытая запись (accessClosed=false, completedAt=null), курс уже
 *   открывали (есть ScormProgress), последняя активность в курсе 14–180 дней назад;
 * - не чаще раза в 45 дней на запись и не больше 2 писем за всё время;
 * - админы/менеджеры не получают;
 * - ВКЛЮЧАЕТСЯ владельцем: SystemSetting `learner_reengage_enabled` = '1'. Пока не
 *   включено — только «would-send» в отчёте cron (текст письма согласуется до запуска).
 * Идемпотентность — EmailDeliveryLog (module='reengage', entityId=Enrollment.id).
 */
import { prisma } from '@/lib/db';
import { sendTransactionalEmail, quoteTitle } from '@/lib/email-service';
import { getSystemSettings } from '@/lib/settings';
import { personalGreeting } from '@/lib/enrollment-nudge';
import { botDeepLink } from '@/lib/social-links';
import { userLinkCodec } from '@/lib/telegram-bot/user-link-sign';

const DAY = 24 * 60 * 60 * 1000;
export const REENGAGE_MIN_IDLE_MS = 14 * DAY;
export const REENGAGE_MAX_IDLE_MS = 180 * DAY;
export const REENGAGE_REPEAT_MS = 45 * DAY;
export const REENGAGE_MAX_TOTAL = 2;
const REENGAGE_MAX_PER_RUN = 10;
export const REENGAGE_ENABLED_KEY = 'learner_reengage_enabled';
const MODULE = 'reengage' as const;

export type ReengageAction = 'sent' | 'failed' | 'would-send' | 'skipped-recent' | 'skipped-limit';

export type ReengageOutcome = {
  enrollmentId: string;
  email: string;
  courseTitle: string;
  idleDays: number;
  action: ReengageAction;
  error?: string;
};

export type ReengageResult = {
  enabled: boolean;
  dryRun: boolean;
  scanned: number;
  sent: number;
  outcomes: ReengageOutcome[];
};

/** Текст письма — отдельной чистой функцией: его показываем владельцу на согласование. */
export function buildReengageEmail(p: {
  name: string | null | undefined;
  courseTitle: string;
  courseUrl: string;
  botUrl: string;
  portalTitle: string;
}): { subject: string; html: string } {
  const course = quoteTitle(p.courseTitle);
  const subject = `${course}: продолжим с того места, где вы остановились`;
  // В середине фразы — со строчной: «Вы начали курс «Интенсив»…», а не «…начали Курс…».
  const courseInText = course.replace(/^Курс /, 'курс ');
  const html = `<p>${personalGreeting(p.name)}</p>
<p>Вы начали ${courseInText} — место, где вы остановились, сохранено. Откройте курс и нажмите «Продолжить»:</p>
<p><a href="${p.courseUrl}" style="display:inline-block;background:#2D1B4E;color:#ffffff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600;">Продолжить обучение</a></p>
<p>Практика лучше всего идёт короткими шагами: 10–15 минут в спокойный момент дня — и одно упражнение, а не весь модуль сразу.</p>
<p>Если что-то мешало — не открывалось видео, непонятно упражнение или хочется свериться, правильно ли получается, — просто ответьте на это письмо. Вопрос по ходу урока можно задать и помощнику прямо в курсе, или написать нам в <a href="${p.botUrl}">Telegram</a>.</p>
<p>С теплом,<br/>команда «Аватэрра»</p>
<p style="font-size:13px;color:#5c5854;">Это напоминание о вашем курсе в ${p.portalTitle}. Больше одного-двух таких писем мы не присылаем.</p>`;
  return { subject, html };
}

export async function isReengageEnabled(): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({ where: { key: REENGAGE_ENABLED_KEY } });
  return row?.value === '1';
}

export async function reengageStalledLearners(opts: { dryRun: boolean; now?: number }): Promise<ReengageResult> {
  const now = opts.now ?? Date.now();
  const enabled = await isReengageEnabled();
  // Выключено владельцем — ведём себя как dry-run: показываем, кому ушло бы.
  const dryRun = opts.dryRun || !enabled;

  const settings = await getSystemSettings();
  const siteUrl = (settings.site_url || 'https://avaterra-school.ru').replace(/\/$/, '');
  const portalTitle = settings.portal_title || 'AVATERRA';

  const staff = await prisma.profile.findMany({
    where: { role: { in: ['admin', 'manager'] } },
    select: { userId: true },
  });
  const staffIds = new Set(staff.map((s) => s.userId));

  const enrollments = await prisma.enrollment.findMany({
    where: { accessClosed: false, completedAt: null },
    include: {
      user: { select: { email: true, displayName: true } },
      course: { select: { title: true } },
    },
    orderBy: { enrolledAt: 'asc' },
  });

  const result: ReengageResult = { enabled, dryRun, scanned: 0, sent: 0, outcomes: [] };

  for (const e of enrollments) {
    if (staffIds.has(e.userId)) continue;
    if (e.expiresAt && e.expiresAt.getTime() < now) continue;
    const last = await prisma.scormProgress.aggregate({
      where: { userId: e.userId, courseId: e.courseId },
      _max: { lastUpdated: true },
    });
    const lastAt = last._max.lastUpdated?.getTime();
    if (!lastAt) continue; // не открывал — это первый этап (enrollment-nudge)
    const idle = now - lastAt;
    if (idle < REENGAGE_MIN_IDLE_MS || idle > REENGAGE_MAX_IDLE_MS) continue;

    result.scanned += 1;
    const email = e.user?.email ?? '';
    const courseTitle = e.course?.title ?? 'ваш курс';
    const base = { enrollmentId: e.id, email, courseTitle, idleDays: Math.floor(idle / DAY) };

    const prev = await prisma.emailDeliveryLog.findMany({
      where: { module: MODULE, entityId: e.id, status: 'sent' },
      select: { createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    if (prev.length >= REENGAGE_MAX_TOTAL) {
      result.outcomes.push({ ...base, action: 'skipped-limit' });
      continue;
    }
    if (prev[0] && now - prev[0].createdAt.getTime() < REENGAGE_REPEAT_MS) {
      result.outcomes.push({ ...base, action: 'skipped-recent' });
      continue;
    }

    if (dryRun) {
      result.outcomes.push({ ...base, action: 'would-send' });
      continue;
    }
    if (result.sent >= REENGAGE_MAX_PER_RUN) break;

    const { subject, html } = buildReengageEmail({
      name: e.user?.displayName,
      courseTitle,
      courseUrl: `${siteUrl}/portal/student/courses/${e.courseId}`,
      botUrl: botDeepLink('reengage', { userId: e.userId, codec: userLinkCodec }),
      portalTitle,
    });
    const res = await sendTransactionalEmail({
      to: email,
      subject,
      html,
      context: { module: MODULE, entityId: e.id, userId: e.userId },
    });
    if (res.ok) {
      result.sent += 1;
      result.outcomes.push({ ...base, action: 'sent' });
      await noteInCrm(e.userId, `Письмо «продолжим обучение» (${courseTitle}): ${base.idleDays} дн. без занятий.`);
    } else {
      result.outcomes.push({ ...base, action: 'failed', error: res.error });
    }
  }
  return result;
}

/** Отметка в карточке лида, если ученик пришёл через CRM (покупатель из бота/сайта). */
async function noteInCrm(userId: string, line: string): Promise<void> {
  try {
    const lead = await prisma.lead.findFirst({
      where: { OR: [{ convertedToUserId: userId }, { linkedUserId: userId }] },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!lead) return;
    const { appendLeadNote } = await import('@/lib/site-lead-intake');
    await appendLeadNote(lead.id, line);
  } catch (e) {
    console.error('[reengage] заметка в CRM:', e);
  }
}
