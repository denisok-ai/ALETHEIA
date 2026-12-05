/**
 * Единый слой исходящей почты: транспорт + общий журнал доставки.
 * Тело письма в журнал не пишем, чтобы не дублировать персональные данные.
 */
import { prisma } from '@/lib/db';
import { sendEmailWithResult, type EmailAttachment, type SendEmailResult } from '@/lib/email';

export type EmailModule =
  | 'auth'
  | 'contact'
  | 'crm'
  | 'tickets'
  | 'notifications'
  | 'mailings'
  | 'comms'
  | 'payments'
  | 'settings'
  | 'inmail'
  | 'installment'
  // Онбординг-напоминания: «записались, но курс не открыли». entityId = Enrollment.id
  // служит ключом идемпотентности (одно напоминание на зачисление).
  | 'onboarding'
  // Заявки с сайта (lib/site-lead-intake.ts): ответ сразу и одно напоминание через сутки.
  // entityId = Lead.id — ключ идемпотентности напоминания.
  | 'lead-ack'
  | 'lead-email-followup'
  // Застрявшие ученики (lib/learner-reengage.ts): entityId = Enrollment.id.
  | 'reengage';

/**
 * Название курса в «ёлочках» — но без задвоения, если кавычки уже есть
 * (напр. «Аватера»: Практик). Иначе в письме выходит ««Аватера»: Практик».
 */
export function quoteTitle(title: string): string {
  const t = title.trim();
  // Кавычки уже есть (в начале или внутри: «Курс «Интенсив» — поток 50») — не оборачиваем,
  // иначе получатся кавычки в кавычках.
  return /[«"„]/.test(t) ? t : `«${t}»`;
}

export interface EmailDeliveryContext {
  module: EmailModule;
  entityId?: string | null;
  userId?: string | null;
  sentBy?: string | null;
  /**
   * Критичное письмо (пароль, доступ к курсу): если отправка НЕ удалась
   * синхронно, шлём Telegram-алерт админам сразу. Асинхронные отлупы (Gmail
   * отбил уже принятое письмо) ловит отдельно scripts/mail-bounce-watch.sh.
   * Вместе они закрывают инцидент Р.: клиент не получил доступ, а мы
   * узнали через 3 недели от него самого.
   */
  critical?: boolean;
}

export interface SendTransactionalEmailInput {
  to: string;
  subject: string;
  html: string;
  from?: string;
  attachments?: EmailAttachment[];
  context: EmailDeliveryContext;
}

function deliveryLogProvider(result: SendEmailResult | { ok: false; error: string; skipped: true }): string {
  if ('skipped' in result && result.skipped) return 'none';
  if (result.ok) return result.provider;
  const p = 'provider' in result ? result.provider : undefined;
  return (p ?? 'resend') as string;
}

async function writeEmailDeliveryLog(params: {
  input: SendTransactionalEmailInput;
  result: SendEmailResult | { ok: false; error: string; skipped: true };
}): Promise<void> {
  try {
    await prisma.emailDeliveryLog.create({
      data: {
        module: params.input.context.module,
        entityId: params.input.context.entityId ?? null,
        userId: params.input.context.userId ?? null,
        recipient: params.input.to,
        subject: params.input.subject,
        status: params.result.ok ? 'sent' : 'skipped' in params.result ? 'skipped' : 'failed',
        provider: deliveryLogProvider(params.result),
        direction: 'outbound',
        errorMessage: params.result.ok ? null : params.result.error.slice(0, 1000),
        sentBy: params.input.context.sentBy ?? null,
      },
    });
  } catch (e) {
    // Журнал не должен ломать бизнес-процесс отправки.
    console.error('[email-service] delivery log failed', e instanceof Error ? e.message : e);
  }
}

export async function sendTransactionalEmail(input: SendTransactionalEmailInput): Promise<SendEmailResult> {
  const to = input.to.trim();
  if (!to || !to.includes('@')) {
    const skipped = { ok: false as const, error: 'Некорректный email получателя', skipped: true as const };
    await writeEmailDeliveryLog({ input: { ...input, to }, result: skipped });
    return { ok: false, error: skipped.error, provider: 'none' };
  }

  const result = await sendEmailWithResult(to, input.subject, input.html, {
    from: input.from,
    attachments: input.attachments,
  });
  await writeEmailDeliveryLog({ input: { ...input, to }, result });

  if (!result.ok && input.context.critical) {
    // Ленивая загрузка, чтобы обычная отправка не тянула Telegram-модуль.
    const { notifyAdminsTelegramAsync } = await import('@/lib/telegram-admin-notify');
    notifyAdminsTelegramAsync('email_delivery_failed', [
      `Не удалось отправить критичное письмо (${input.context.module}).`,
      `Кому: ${to}`,
      `Тема: ${input.subject}`,
      `Причина: ${result.error.slice(0, 200)}`,
      'Клиент мог не получить доступ/пароль — свяжитесь или задайте пароль вручную (scripts/admin-set-user-password.ts).',
    ]);
  }

  return result;
}
