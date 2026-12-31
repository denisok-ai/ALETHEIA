import type { Metadata } from 'next';
import { Toaster } from 'sonner';
import './globals.css';
import { Header } from '@/components/sections/Header';
import { FooterOnPublicOnly } from '@/components/FooterOnPublicOnly';
import { ChunkLoadRecovery } from '@/components/ChunkLoadRecovery';
import { SessionProvider } from '@/components/providers/SessionProvider';
import { getSystemSettings } from '@/lib/settings';
import { JsonLdOrganization } from '@/components/JsonLdOrganization';
import { CookieConsentBanner } from '@/components/CookieConsentBanner';
import { YandexMetrika } from '@/components/YandexMetrika';
import { SiteAnalytics } from '@/components/SiteAnalytics';
import { AnalyticsGate } from '@/components/AnalyticsGate';
import { JsonLdWebSite } from '@/components/JsonLdWebSite';
import { RootMain } from '@/components/RootMain';
import { ChatBotLazy } from '@/components/ChatBotLazy';
import { normalizeSiteUrl } from '@/lib/site-url';
import { BRAND_SITE_NAME } from '@/lib/brand';
import { getPublicProducts } from '@/lib/shop/public-products';
import { currentAcqRef } from '@/lib/social/current-ref';
import { getMaxBotUsername, maxBotDeepLink } from '@/lib/max-bot/links';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSystemSettings();
  const siteUrl = normalizeSiteUrl(settings.site_url || 'https://avaterra-school.ru');
  const yandexVerification = process.env.NEXT_PUBLIC_YANDEX_VERIFICATION || '0dec6f2dc03cbfd9';
  // Из БД (Портал → Настройки → google_site_verification): токен можно
  // вставить с телефона без деплоя. Env остаётся резервным путём.
  const googleSiteVerification = settings.google_site_verification?.trim();
  const bingSiteVerification = settings.bing_site_verification?.trim();
  let metadataBase: URL;
  try {
    metadataBase = new URL(siteUrl);
  } catch {
    metadataBase = new URL('https://avaterra-school.ru');
  }
  const ogDescription =
    'АВАТЕРРА — онлайн-школа мышечного тестирования Татьяны Стрельцовой. Практикум «Тело знает всё»: учитесь присматриваться к телесному и эмоциональному напряжению через обратную связь мышц. Самостоятельно, в своём темпе.';
  const ogTitle = 'Курс по мышечному тестированию онлайн | Школа АВАТЕРРА';

  return {
    metadataBase,
    title: {
      default: ogTitle,
      template: '%s | АВАТЕРРА',
    },
    description: ogDescription,
    keywords: [
      'кинезиология',
      'мышечное тестирование',
      'АВАТЕРРА',
      'AVATERRA',
      'тело знает всё',
      'Татьяна Стрельцова',
      'психосоматика',
      'онлайн курс кинезиология',
    ],
    applicationName: 'АВАТЕРРА',
    authors: [{ name: 'Татьяна Стрельцова', url: siteUrl }],
    creator: 'АВАТЕРРА',
    publisher: 'АВАТЕРРА',
    icons: {
      // Квадратные размеры заданы явно: Яндекс.Вебмастер требует «большую
      // иконку» ≥120×120 и не засчитывает нессиметричный логотип с sizes:any
      // (диагностика BIG_FAVICON_ABSENT, 30.08.2026).
      icon: [
        { url: '/images/icons/favicon-120.png', type: 'image/png', sizes: '120x120' },
        { url: '/images/icons/favicon-512.png', type: 'image/png', sizes: '512x512' },
      ],
      shortcut: '/images/icons/favicon-120.png',
      apple: [{ url: '/images/icons/favicon-180.png', type: 'image/png', sizes: '180x180' }],
    },
    formatDetection: { telephone: false },
    verification: {
      yandex: yandexVerification,
      ...(googleSiteVerification ? { google: googleSiteVerification } : {}),
      ...(bingSiteVerification ? { other: { 'msvalidate.01': bingSiteVerification } } : {}),
    },
    // Canonical задают только страницы (app/page.tsx и публичные page.tsx).
    // Корневой canonical на главную раньше мог «схлопнуть» URL без своего
    // generateMetadata в один адрес — это вредно для индексации.
    alternates: {
      types: {
        'application/rss+xml': `${siteUrl}/feed.xml`,
      },
    },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      type: 'website',
      url: siteUrl,
      locale: 'ru_RU',
      siteName: 'АВАТЕРРА',
      images: [
        {
          url: '/images/og/og-default.png',
          width: 1200,
          height: 630,
          alt: 'АВАТЕРРА — школа мышечного тестирования и кинезиологии',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description: ogDescription,
      images: ['/images/og/og-default.png'],
    },
    robots: { index: true, follow: true, googleBot: { index: true, follow: true } },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getSystemSettings();
  // Метка первого касания для ссылок в бота (футер и чат-бот — клиентские, получают строку пропом).
  const acqRef = await currentAcqRef();
  const siteUrl = normalizeSiteUrl(settings.site_url || 'https://avaterra-school.ru');
  // Бот школы в MAX: ссылка только когда бот включён (клиентскому футеру отдаём готовую строку).
  const maxUsername = await getMaxBotUsername();
  const maxBotHref = maxUsername ? maxBotDeepLink(maxUsername, 'site-footer', { ref: acqRef }) : null;
  // Продуктовая линейка для hasOfferCatalog в разметке организации
  const orgOffers = (await getPublicProducts()).map((p) => ({
    name: p.name,
    price: p.price,
    slug: p.slug,
  }));
  return (
    <html lang="ru">
      <body className="min-h-screen font-body antialiased">
        <JsonLdOrganization
          siteUrl={siteUrl}
          phone={settings.contact_phone}
          offers={orgOffers.length ? orgOffers : undefined}
        />
        <JsonLdWebSite siteUrl={siteUrl} name={BRAND_SITE_NAME} />
        <AnalyticsGate>
          <YandexMetrika />
          <SiteAnalytics />
        </AnalyticsGate>
        <CookieConsentBanner />
        <ChunkLoadRecovery />
        <SessionProvider>
          {/* Без общего <Suspense>: он отдавал весь сайт в <div hidden> до выполнения JS (найдено 31.12.2026).
              Кому нужна граница (useSearchParams) — ставит её у себя. */}
          <Header />
          <RootMain>{children}</RootMain>
          <ChatBotLazy acqRef={acqRef} />
          <FooterOnPublicOnly
            contactPhone={settings.contact_phone || undefined}
            acqRef={acqRef}
            maxBotHref={maxBotHref}
          />
          <Toaster richColors position="top-center" />
        </SessionProvider>
      </body>
    </html>
  );
}
