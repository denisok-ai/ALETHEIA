/**
 * Cron: напоминание «записались на курс, но так и не открыли» и второй этап —
 * «открыли и застряли» (lib/learner-reengage.ts, включается настройкой).
 * GET с заголовком Authorization: Bearer CRON_SECRET — см. docs/Env-Config.md.
 *
 * ?dry=1 — только показать кандидатов (ничего не шлёт, heartbeat не пишет).
 * Идемпотентность и границы окна — в lib/enrollment-nudge.ts.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireCronAuth } from '@/lib/cron-auth';
import { markCronOk } from '@/lib/cron-heartbeat';
import { nudgeInactiveEnrollees } from '@/lib/enrollment-nudge';
import { reengageStalledLearners } from '@/lib/learner-reengage';
import { notifyAdminsTelegramAsync } from '@/lib/telegram-admin-notify';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const authError = await requireCronAuth(request);
  if (authError) return authError;

  const dryRun = new URL(request.url).searchParams.get('dry') === '1';
  const result = await nudgeInactiveEnrollees({ dryRun });
  // Второй этап: открыли курс и застряли (lib/learner-reengage.ts). Пока владелец
  // не включил learner_reengage_enabled — только отчёт «кому ушло бы».
  const reengage = await reengageStalledLearners({ dryRun });
  if (!dryRun && reengage.sent > 0) {
    notifyAdminsTelegramAsync('content_ops', [
      `Ученикам, застрявшим в курсе, отправлено напоминаний: ${reengage.sent}.`,
      ...reengage.outcomes
        .filter((o) => o.action === 'sent')
        .map((o) => `· ${o.courseTitle} — ${o.idleDays} дн. без занятий`),
    ]);
  }

  // Heartbeat пишем только за реальный прогон, а не за ручной dry-run-пробник.
  if (!dryRun) await markCronOk('nudge-inactive-enrollees');

  return NextResponse.json({ ...result, reengage });
}
