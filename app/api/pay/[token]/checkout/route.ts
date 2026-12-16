import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { createPayKeeperInvoice } from '@/lib/paykeeper';
import {
  CHECKOUT_REQUEST_CLIENT_MESSAGE,
  getPaymentsMode,
  getPaymentsProvider,
  recordCheckoutRequest,
} from '@/lib/payments/checkout-request';
import { createYooKassaCheckout } from '@/lib/yookassa/checkout';
import { buildPaykeeperServiceNamePayload } from '@/lib/paykeeper/fiscal';
import { checkRateLimit } from '@/lib/rate-limit';
import { writePaykeeperIntegrationLog } from '@/lib/paykeeper-integration-log';
import { acqRefFromRequest } from '@/lib/social/ref-tracking';

export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const rateLimited = checkRateLimit(req, 'pay-checkout', 10);
  if (rateLimited) return rateLimited;

  const link = await prisma.paymentLink.findUnique({
    where: { token: params.token },
    include: { product: true },
  });
  if (!link) {
    return NextResponse.json({ error: 'Ссылка не найдена' }, { status: 404 });
  }
  if (link.status !== 'pending') {
    return NextResponse.json({ error: 'Ссылка уже оплачена или истекла' }, { status: 400 });
  }
  const now = new Date();
  if (link.product.expiresAt && link.product.expiresAt < now) {
    await prisma.paymentLink.update({
      where: { id: link.id },
      data: { status: 'expired' },
    });
    return NextResponse.json({ error: 'Срок действия ссылки истёк' }, { status: 400 });
  }
  const body = await req.json().catch(() => ({}));
  const clientEmail = body.clientEmail || link.clientEmail || '';
  const clientName = body.clientName || link.clientName || '';
  if (!clientEmail) {
    return NextResponse.json({ error: 'Укажите email' }, { status: 400 });
  }
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRe.test(clientEmail)) {
    return NextResponse.json({ error: 'Некорректный email' }, { status: 400 });
  }
  if (link.product.priceRub < 10) {
    return NextResponse.json({ error: 'Минимальная сумма оплаты — 10 ₽' }, { status: 400 });
  }
  const orderNumber = `PL-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const order = await prisma.order.create({
    data: {
      orderNumber,
      tariffId: `personal-${link.productId}`,
      amount: link.product.priceRub,
      clientEmail,
      clientName,
      acqRef: acqRefFromRequest(req),
      status: 'pending',
    },
  });
  // Касса выключена — заявка вместо счёта (заказ уже сохранён как pending).
  if ((await getPaymentsMode()) === 'request') {
    await recordCheckoutRequest({
      orderNumber,
      productName: link.product.name,
      amount: link.product.priceRub,
      email: clientEmail,
      name: clientName ?? '',
      via: 'персональная ссылка оплаты',
      acqRef: acqRefFromRequest(req),
    });
    return NextResponse.json({
      requestAccepted: true,
      message: CHECKOUT_REQUEST_CLIENT_MESSAGE,
      orderNumber: order.orderNumber,
    });
  }

  const siteUrl = process.env.NEXT_PUBLIC_URL || 'https://avaterra-school.ru';

  // Провайдер ЮKassa: платёж создаём сразу, ссылку на товар связываем с заказом.
  if ((await getPaymentsProvider()) === 'yookassa') {
    try {
      const yk = await createYooKassaCheckout({
        orderNumber,
        amountRub: link.product.priceRub,
        productName: link.product.name,
        email: clientEmail,
        siteBase: siteUrl,
        returnPath: `/pay/${params.token}/success`,
      });
      await prisma.paymentLink.update({
        where: { id: link.id },
        data: { clientEmail, clientName, orderId: order.id },
      });
      await writePaykeeperIntegrationLog({
        direction: 'outbound',
        event: 'yookassa.payment_link.checkout',
        status: 'success',
        orderNumber,
        message: `Персональный товар: ${link.product.name}, ${link.product.priceRub}₽ (ЮKassa ${yk.paymentId})`,
      });
      return NextResponse.json({ invoiceUrl: yk.confirmationUrl, orderNumber });
    } catch (ykErr) {
      const msg = ykErr instanceof Error ? ykErr.message : 'Ошибка ЮKassa';
      console.error('[yookassa] payment link checkout:', msg);
      await prisma.order.delete({ where: { id: order.id } }).catch(() => {});
      await writePaykeeperIntegrationLog({
        direction: 'outbound',
        event: 'yookassa.payment_link.checkout',
        status: 'error',
        orderNumber,
        message: msg.slice(0, 500),
      });
      return NextResponse.json(
        {
          error:
            'Платёжный сервис временно недоступен. Попробуйте ещё раз через несколько минут. Если не получится, напишите нам через страницу контактов.',
        },
        { status: 502 }
      );
    }
  }

  const successRedirectUrl = `${siteUrl}/pay/${params.token}/success`;
  const serviceNamePayload = await buildPaykeeperServiceNamePayload(
    link.product.name,
    link.product.priceRub,
    successRedirectUrl
  );
  try {
    const inv = await createPayKeeperInvoice({
      sum: link.product.priceRub,
      orderid: orderNumber,
      clientid: clientEmail,
      service_name: serviceNamePayload,
      client_email: clientEmail,
      successRedirectUrl,
    });
    await prisma.paymentLink.update({
      where: { id: link.id },
      data: {
        clientEmail,
        clientName,
        orderId: order.id,
        paykeeperInvoiceId: inv.invoiceId,
        paykeeperInvoiceUrl: inv.paymentUrl,
      },
    });
    await prisma.order.update({
      where: { id: order.id },
      data: {
        paykeeperInvoiceId: inv.invoiceId,
        paykeeperInvoiceUrl: inv.paymentUrl,
      },
    });
    await writePaykeeperIntegrationLog({
      direction: 'outbound',
      event: 'payment_link.checkout',
      status: 'success',
      orderNumber,
      message: `Персональный товар: ${link.product.name}, ${link.product.priceRub}₽`,
    });
    return NextResponse.json({ invoiceUrl: inv.paymentUrl, orderNumber });
  } catch (pkErr) {
    const msg = pkErr instanceof Error ? pkErr.message : 'Ошибка PayKeeper';
    await prisma.order.delete({ where: { id: order.id } }).catch(() => {});
    await writePaykeeperIntegrationLog({
      direction: 'outbound',
      event: 'payment_link.checkout',
      status: 'error',
      orderNumber,
      message: msg.slice(0, 500),
    });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
