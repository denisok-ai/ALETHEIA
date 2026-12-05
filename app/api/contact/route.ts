import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { getSystemSettings } from '@/lib/settings';
import { checkRateLimit } from '@/lib/rate-limit';
import { sendTransactionalEmail } from '@/lib/email-service';
import { processSiteLead } from '@/lib/site-lead-intake';
import { notifyAdminsTelegramAsync } from '@/lib/telegram-admin-notify';
import { buildContactNotificationEmail } from '@/lib/email-templates';
import { acqRefFromRequest } from '@/lib/social/ref-tracking';

export async function POST(request: NextRequest) {
  const rateLimitRes = checkRateLimit(request, 'contact', 5);
  if (rateLimitRes) return rateLimitRes;

  try {
    const settings = await getSystemSettings();
    const fromEmail = settings.resend_from || 'onboarding@resend.dev';
    const notifyEmail = settings.resend_notify_email || settings.resend_from;
    const body = await request.json();
    const { name, phone, email, message, website } = body;
    // Защита от спама: honeypot-поле должно быть пустым
    if (website && String(website).trim() !== '') {
      return NextResponse.json({ error: 'Ошибка отправки' }, { status: 400 });
    }
    if (!name || !phone) {
      return NextResponse.json({ error: 'Укажите имя и телефон' }, { status: 400 });
    }
    const phoneDigits = String(phone).replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      return NextResponse.json({ error: 'Укажите корректный номер телефона' }, { status: 400 });
    }

    let leadId: string | null = null;
    let leadNum: number | null = null;
    try {
      const lead = await prisma.lead.create({
        data: {
          name: String(name).slice(0, 200),
          phone: String(phone).slice(0, 50),
          email: email ? String(email).slice(0, 200) : null,
          message: message ? String(message).slice(0, 2000) : null,
          source: 'form',
          acqRef: acqRefFromRequest(request),
        },
      });
      leadId = String(lead.id);
      leadNum = lead.id;
    } catch (dbErr) {
      console.error('Lead insert:', dbErr);
    }

    if (notifyEmail) {
      const emailTemplate = buildContactNotificationEmail({
        name: String(name).slice(0, 200),
        phone: String(phone).slice(0, 50),
        email: email ? String(email).slice(0, 200) : null,
        message: message ? String(message).slice(0, 2000) : null,
      });
      const notifyResult = await sendTransactionalEmail({
        from: fromEmail,
        to: notifyEmail,
        subject: emailTemplate.subject,
        html: emailTemplate.html,
        context: { module: 'contact', entityId: leadId },
      });
      if (!notifyResult.ok) {
        console.error('Contact notify email failed:', notifyResult.error);
      }
    }

    // Письмо-ответ клиенту, мост в бота, заметка в CRM и алерт — lib/site-lead-intake.ts.
    let telegramUrl: string | undefined;
    let maxUrl: string | null = null;
    if (leadNum) {
      const intake = await processSiteLead({
        leadId: leadNum,
        kind: 'form',
        name: String(name).slice(0, 200),
        phone: String(phone).slice(0, 50),
        email: email ? String(email).slice(0, 200) : null,
        question: message ? String(message).slice(0, 2000) : null,
      });
      telegramUrl = intake.telegramUrl;
      maxUrl = intake.maxUrl;
    } else {
      // Лид не записался в БД — админ всё равно должен узнать о человеке.
      notifyAdminsTelegramAsync('contact_lead', [
        'Заявка с формы (в CRM НЕ записалась — внесите вручную).',
        `Имя: ${String(name).slice(0, 200)}`,
        `Телефон: ${String(phone).slice(0, 50)}`,
        ...(email ? [`Email: ${String(email).slice(0, 200)}`] : []),
      ]);
    }

    return NextResponse.json({ success: true, telegramUrl, maxUrl });
  } catch (error) {
    console.error('Contact API error:', error);
    return NextResponse.json({ error: 'Ошибка отправки' }, { status: 500 });
  }
}
