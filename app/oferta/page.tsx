import type { Metadata } from 'next';
import Link from 'next/link';
import { getSystemSettings } from '@/lib/settings';
import { buildPublicPageMetadata } from '@/lib/seo/metadata-helpers';
import { DEFAULT_OG_IMAGE_PATH } from '@/lib/seo/pages';
import { normalizeSiteUrl } from '@/lib/site-url';
import { SELLER_EMAIL, SELLER_INN, SELLER_LEGAL_ADDRESS, SELLER_LEGAL_NAME, SELLER_OGRN } from '@/lib/legal/seller';

const DESCRIPTION =
  'Публичная оферта АВАТЕРРА: условия оплаты, доступа к курсам в личном кабинете и возврата средств. Образовательные и консультационные услуги.';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSystemSettings();
  const base = normalizeSiteUrl(settings.site_url || 'https://avaterra-school.ru').replace(/\/$/, '');
  const canonical = `${base}/oferta`;
  const title = 'Публичная оферта';
  return {
    ...buildPublicPageMetadata({
      title,
      description: DESCRIPTION,
      canonical,
      ogImageUrl: `${base}${DEFAULT_OG_IMAGE_PATH}`,
    }),
  };
}

const tocItems = [
  { id: 'oplata' as const, label: 'Условия оплаты' },
  { id: 'dostup' as const, label: 'Доступ к материалам' },
  { id: 'vozvrat' as const, label: 'Возвраты' },
];

/**
 * Публичная оферта на оказание образовательных и консультационных услуг школы АВАТЕРРА.
 */
export default async function OfertaPage() {
  const settings = await getSystemSettings();
  const phone = settings.contact_phone?.trim() || null;
  return (
    <div className="mx-auto max-w-3xl px-4 py-16 font-body">
      <h1 className="font-heading text-3xl font-semibold text-[var(--text)]">Публичная оферта</h1>
      <p className="mt-2 text-sm text-[var(--portal-text-muted)]">
        Школа АВАТЕРРА (Phygital школа мышечного тестирования). Актуальная версия размещена на сайте.
      </p>

      <nav
        className="mt-8 rounded-[var(--card-radius)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]"
        aria-label="Разделы: оплата, доступ, возврат"
      >
        <p className="text-xs font-medium uppercase tracking-wide text-[var(--text-soft)]">На этой странице</p>
        <ul className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-3">
          {tocItems.map(({ id, label }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className="inline-flex rounded-full border border-[#D4AF37]/45 bg-amber-50 px-3 py-1.5 text-sm text-[var(--text)] transition hover:border-[#D4AF37] hover:bg-amber-100/90"
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-10 max-w-[var(--prose-max-width)] space-y-8 font-body leading-[var(--leading-body)] text-[var(--text)]">
        <section>
          <h2 className="font-heading text-xl font-semibold text-[var(--text)]">1. Общие положения</h2>
          <p className="mt-2">
            <strong>
              Исполнитель — {SELLER_LEGAL_NAME} (ОГРН {SELLER_OGRN}, ИНН {SELLER_INN}), адрес: {SELLER_LEGAL_ADDRESS},
              далее — Исполнитель;
            </strong>{' '}
            образовательные и информационные материалы школы «Аватэрра» (avaterra-school.ru) предоставляются
            Исполнителем.
          </p>
          <p className="mt-2">
            Настоящая оферта является официальным предложением Исполнителя заключить договор на оказание образовательных
            и консультационных услуг на условиях, изложенных ниже. Акцептом оферты считается оплата услуг или подача
            заявки через формы сайта и последующее подтверждение Исполнителем.
          </p>
        </section>

        <section>
          <h2 className="font-heading text-xl font-semibold text-[var(--text)]">2. Предмет договора</h2>
          <p className="mt-2">
            Исполнитель оказывает Заказчику услуги в области кинезиологии, мышечного тестирования, консультаций и
            образовательных программ (курсы, тренинги, индивидуальные и групповые занятия) в соответствии с выбранным
            форматом и тарифом, указанным на сайте avaterra-school.ru.
          </p>
        </section>

        <section>
          <h2 className="font-heading text-xl font-semibold text-[var(--text)]">3. Порядок оказания услуг</h2>
          <p className="mt-2">
            Сроки, форма (очно/онлайн) и порядок оказания услуг согласовываются после приёма заявки. Доступ к
            онлайн-курсам и материалам предоставляется после подтверждения оплаты в личном кабинете на портале.
            Исполнитель вправе использовать технические средства (платформа, SCORM-контент, мессенджеры) для оказания
            услуг.
          </p>
        </section>

        <section aria-labelledby="oferta-section-4">
          <h2 id="oferta-section-4" className="font-heading text-xl font-semibold text-[var(--text)]">
            4. Условия оплаты, доступа и возврата
          </h2>
          <p className="mt-2 text-sm text-[var(--portal-text-muted)]">
            Ниже — условия оплаты, доступа к цифровым материалам и возврата денежных средств.
          </p>

          <section id="oplata" className="mt-8 scroll-mt-28" aria-labelledby="oplata-heading">
            <h3 id="oplata-heading" className="font-heading text-lg font-semibold text-[var(--text)]">
              4.1. Условия оплаты
            </h3>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                Цены на услуги указаны на сайте в рублях РФ. Оплата принимается способами, размещёнными на сайте, в том
                числе через платёжного оператора (например PayKeeper) по защищённому соединению.
              </li>
              <li>
                Момент акцепта оферты при оплате онлайн: списание денежных средств в соответствии с правилами платёжной
                системы и получение подтверждения об успешной оплате.
              </li>
              <li>
                Подтверждение платежа и электронные уведомления направляются Заказчику на указанный при оформлении адрес
                электронной почты; они служат справкой о факте оплаты и не заменяют бухгалтерские документы, если иное
                не предусмотрено законодательством и договорённостью сторон.
              </li>
            </ul>
          </section>

          <section id="dostup" className="mt-8 scroll-mt-28" aria-labelledby="dostup-heading">
            <h3 id="dostup-heading" className="font-heading text-lg font-semibold text-[var(--text)]">
              4.2. Доступ к материалам
            </h3>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                После подтверждения оплаты доступ к оплаченным цифровым материалам (в том числе курсам в личном
                кабинете) предоставляется на портале по адресу, указанному на сайте (раздел «Портал» / вход в учётную
                запись).
              </li>
              <li>
                Для входа используется учётная запись, связанная с email, указанным при покупке или регистрации.
                Рекомендуем сохранять доступ к почте и паролю.
              </li>
              <li>
                Услуги в цифровом формате оказываются дистанционно; для просмотра материалов нужны устройство с доступом
                в интернет и актуальный браузер. Технические сбои со стороны провайдера или оборудования Заказчика не
                являются основанием для переноса сроков со стороны Исполнителя, если иное не согласовано отдельно.
              </li>
              <li>
                <Link href="/login" className="text-[#D4AF37] underline hover:text-[#e8c85c]">
                  Вход в личный кабинет
                </Link>{' '}
                и раздел «Мои курсы» — после авторизации.
              </li>
            </ul>
          </section>

          <section id="vozvrat" className="mt-8 scroll-mt-28" aria-labelledby="vozvrat-heading">
            <h3 id="vozvrat-heading" className="font-heading text-lg font-semibold text-[var(--text)]">
              4.3. Возвраты
            </h3>
            <p className="mt-3 font-semibold text-[var(--text)]">Цифровые материалы с самостоятельным доступом</p>
            <p className="mt-1 text-sm text-[var(--portal-text-muted)]">
              Видеопрактикум и иные материалы, которые Заказчик проходит без участия преподавателя или куратора.
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                Услуга состоит в предоставлении Заказчику доступа к материалам на оплаченный период. Доступ открывается
                автоматически сразу после подтверждения оплаты; с этого момента услуга считается оказанной в полном
                объёме.
              </li>
              <li>
                Оплачивая такой продукт, Заказчик подтверждает, что до оплаты ознакомился(ась) с описанием продукта и
                его составом, и прямо соглашается с тем, что доступ открывается немедленно после оплаты.
              </li>
              <li>
                Если доступ не был предоставлен по причинам, зависящим от Исполнителя, Исполнитель предоставляет доступ
                или возвращает полную стоимость оплаченного продукта.
              </li>
              <li>
                Возврат денежных средств, когда он положен, производится тем же способом, которым была произведена
                оплата, в сроки, установленные законодательством Российской Федерации.
              </li>
            </ul>
            <p className="mt-6 font-semibold text-[var(--text)]">Услуги с живым участием</p>
            <p className="mt-1 text-sm text-[var(--portal-text-muted)]">
              Наставничество, консультации, групповые занятия.
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5">
              <li>
                При отказе Заказчика от такой услуги Исполнитель возвращает оплаченную сумму за вычетом фактически
                понесённых Исполнителем расходов, связанных с исполнением договора (ст. 32 Закона о защите прав
                потребителей, ст. 782 Гражданского кодекса РФ).
              </li>
            </ul>
            <ul className="mt-6 list-disc space-y-2 pl-5">
              <li>
                Для рассмотрения заявки на возврат Заказчик направляет обращение через контакты, указанные на сайте
                (форма обратной связи, email поддержки), с указанием заказа и причины. Сроки ответа — в разумных
                пределах, если иной срок не установлен законом.
              </li>
              <li>Права потребителя, предусмотренные законодательством Российской Федерации, сохраняются.</li>
            </ul>
          </section>
        </section>

        <section>
          <h2 className="font-heading text-xl font-semibold text-[var(--text)]">5. Персональные данные</h2>
          <p className="mt-2">
            Обработка персональных данных Заказчика осуществляется в соответствии с{' '}
            <Link href="/privacy" className="text-[#D4AF37] underline hover:text-[#e8c85c]">
              политикой конфиденциальности
            </Link>
            . Передавая заявку и оплачивая услуги, Заказчик даёт согласие на обработку персональных данных в объёме,
            необходимом для исполнения договора.
          </p>
        </section>

        <section>
          <h2 className="font-heading text-xl font-semibold text-[var(--text)]">6. Заключительные положения</h2>
          <p className="mt-2">
            По вопросам оферты и оказания услуг можно обратиться через форму обратной связи на сайте или по контактам,
            указанным в разделе «Контакты». Исполнитель оставляет за собой право изменять условия оферты с публикацией
            актуальной версии на сайте.
          </p>
        </section>

        <section id="rekvizity" className="scroll-mt-28" aria-labelledby="rekvizity-heading">
          <h2 id="rekvizity-heading" className="font-heading text-xl font-semibold text-[var(--text)]">
            7. Реквизиты Исполнителя
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Наименование: {SELLER_LEGAL_NAME}</li>
            <li>ОГРН: {SELLER_OGRN}</li>
            <li>ИНН: {SELLER_INN}</li>
            <li>Юридический адрес: {SELLER_LEGAL_ADDRESS}</li>
            <li>
              Email:{' '}
              <a href={`mailto:${SELLER_EMAIL}`} className="text-[#D4AF37] underline hover:text-[#e8c85c]">
                {SELLER_EMAIL}
              </a>
            </li>
            {phone ? (
              <li>
                Телефон:{' '}
                <a href={`tel:${phone.replace(/\D/g, '')}`} className="text-[#D4AF37] underline hover:text-[#e8c85c]">
                  {phone}
                </a>
              </li>
            ) : null}
          </ul>
        </section>
      </div>

      <Link href="/" className="mt-12 inline-block text-[#D4AF37] hover:underline">
        ← На главную
      </Link>
    </div>
  );
}
