import type { Metadata } from 'next';
import dynamic from 'next/dynamic';
import { AnalyticsHomeEngagement } from '@/components/AnalyticsHomeEngagement';
import { Hero } from '@/components/sections/Hero';
import { JsonLdCourse } from '@/components/JsonLdCourse';
import { JsonLdLandingFaq } from '@/components/JsonLdLandingFaq';
import { LandingBlog } from '@/components/sections/LandingBlog';
import { LandingFAQ } from '@/components/sections/LandingFAQ';
import { LandingGlossary } from '@/components/sections/LandingGlossary';
import { TelegramPromo } from '@/components/TelegramPromo';
import { getSystemSettings } from '@/lib/settings';
import { currentAcqRef } from '@/lib/social/current-ref';
import { DEFAULT_OG_IMAGE_PATH, SEO_HOME } from '@/lib/seo/pages';
import { normalizeSiteUrl } from '@/lib/site-url';
import { getPublicProducts } from '@/lib/shop/public-products';
import type { TariffItem } from '@/components/sections/Pricing';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSystemSettings();
  const base = normalizeSiteUrl(settings.site_url || 'https://avaterra-school.ru').replace(/\/$/, '');
  const canonical = `${base}/`;
  const ogImageAbs = `${base}${DEFAULT_OG_IMAGE_PATH}`;
  return {
    title: { absolute: SEO_HOME.title },
    description: SEO_HOME.description,
    alternates: { canonical },
    openGraph: {
      title: SEO_HOME.title,
      description: SEO_HOME.description,
      url: canonical,
      type: 'website',
      locale: 'ru_RU',
      siteName: 'АВАТЕРРА',
      images: [{ url: ogImageAbs, width: 1200, height: 630, alt: SEO_HOME.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: SEO_HOME.title,
      description: SEO_HOME.description,
      images: [ogImageAbs],
    },
    robots: { index: true, follow: true },
  };
}

// Секции ниже первого экрана — отдельные чанки (дизайн не меняется, SSR сохранён)
const HowItWorks = dynamic(() => import('@/components/sections/HowItWorks').then((m) => m.HowItWorks), { ssr: true });
const About = dynamic(() => import('@/components/sections/About').then((m) => m.About), { ssr: true });
const Program = dynamic(() => import('@/components/sections/Program').then((m) => m.Program), { ssr: true });
const Author = dynamic(() => import('@/components/sections/Author').then((m) => m.Author), { ssr: true });
const Testimonials = dynamic(() => import('@/components/sections/Testimonials').then((m) => m.Testimonials), {
  ssr: true,
});
const Pricing = dynamic(() => import('@/components/sections/Pricing').then((m) => m.Pricing), { ssr: true });
const FAQ = dynamic(() => import('@/components/sections/FAQ').then((m) => m.FAQ), { ssr: true });
export default async function HomePage() {
  const settings = await getSystemSettings();
  const acqRef = await currentAcqRef();
  const siteUrl = normalizeSiteUrl(settings.site_url || 'https://avaterra-school.ru');
  const base = siteUrl.replace(/\/$/, '');
  // Товары рендерятся на сервере: поисковики видят реальные тарифы, а не fallback после гидрации
  const products = await getPublicProducts();
  const tariffs: TariffItem[] = products.map((p) => ({
    id: p.slug,
    slug: p.slug,
    name: p.name,
    price: p.price,
    description: p.cardDescription,
    features: p.features,
    popular: p.slug === 'telo-znaet-vse',
    imageUrl: p.imageUrl,
    installmentEnabled: p.installmentEnabled,
    maxInstallments: p.maxInstallments,
  }));
  const courseOffers = products.map((p) => ({
    name: p.name,
    price: p.price,
    url: `${base}/services/${p.slug}`,
  }));
  return (
    <>
      <AnalyticsHomeEngagement />
      <JsonLdCourse siteUrl={siteUrl} offers={courseOffers.length ? courseOffers : undefined} />
      <JsonLdLandingFaq />
      <Hero />
      <HowItWorks />
      <About />
      <Program />
      <Author />
      <Testimonials />
      <LandingBlog />
      <LandingGlossary />
      <TelegramPromo variant="section" source="landing" acqRef={acqRef} />
      <LandingFAQ />
      <Pricing initialProducts={tariffs.length ? tariffs : undefined} />
      <FAQ />
    </>
  );
}
