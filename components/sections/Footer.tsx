'use client';

import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Mail, MapPin, Phone } from 'lucide-react';
import { SocialLinks } from '@/components/SocialLinks';
import { BrandLogo } from '@/components/BrandLogo';
import { BRAND_SCHOOL_LINE, BRAND_SITE_NAME } from '@/lib/brand';
import { courseIntro } from '@/lib/content/course-lynda-teaser';
import { getPdnOperatorPublic } from '@/lib/pdn-public';
import { SELLER_FOOTER_LINE } from '@/lib/legal/seller';
import { botDeepLink, TELEGRAM_BOT_USERNAME } from '@/lib/social-links';

function FooterTelegramIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M21.94 4.66a1.28 1.28 0 0 0-1.32-.18L2.93 11.3a1.2 1.2 0 0 0 .09 2.23l4.74 1.58 1.82 5.52a1.2 1.2 0 0 0 1.87.5l2.6-2.28 4.83 3.56a1.2 1.2 0 0 0 1.9-.78l2.14-15.47ZM9.28 13.87l8.11-5.05-6.2 6.72-.28 2.98 2.37-4.65Z" />
    </svg>
  );
}

interface FooterProps {
  /** Из настроек портала (БД). Если не задан — блок телефона не показывается. */
  contactPhone?: string | null;
  /** Метка первого касания (cookie av_ref), передаётся из layout. */
  acqRef?: string | null;
  /** Диплинк на бота школы в MAX; null — бот не включён, ссылку не показываем. */
  maxBotHref?: string | null;
}

/**
 * Выдуманных контактов быть не должно.
 *
 * Раньше здесь стояли заглушки «+7 (495) 123-45-67» и «Москва, ул. Здоровья,
 * д. 10» — они уходили и в разметку schema.org. Несуществующие NAP-данные
 * поисковики считают признаком недостоверного бизнеса, а посетитель по такому
 * телефону просто не дозвонится. Лучше не показать контакт, чем показать
 * ложный: пустое место видно владельцу, а фальшивый номер выглядит настоящим.
 */
export function Footer({ contactPhone, acqRef = null, maxBotHref = null }: FooterProps) {
  const phone = contactPhone?.trim() || null;
  const phoneHref = phone && phone.replace(/\D/g, '').length >= 10 ? `tel:${phone.replace(/\D/g, '')}` : null;
  const op = getPdnOperatorPublic();
  return (
    <footer id="footer" className="border-t border-[var(--border)] bg-[var(--lavender-light)] py-16 md:py-20">
      <div className="mx-auto max-w-6xl px-5 md:px-6">
        <div className="grid gap-12 md:grid-cols-3 text-center md:text-left">
          <div>
            <Link
              href="#hero"
              className="inline-flex items-center gap-2 font-heading text-xl font-semibold text-[var(--text)] hover:text-plum transition-colors"
            >
              <BrandLogo knockout={false} withVisibleBrandText heightClass="h-[3.9375rem]" />
              <span>{BRAND_SITE_NAME}</span>
            </Link>
            <p className="mt-2 text-sm text-[var(--text-muted)]">{BRAND_SCHOOL_LINE}</p>
            <SocialLinks className="mt-4 justify-center md:justify-start" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--text)] mb-2">Контакты</p>
            <ul className="space-y-1 text-sm text-[var(--text-muted)]">
              {phone && phoneHref ? (
                <li>
                  <a
                    href={phoneHref}
                    className="flex items-center justify-center gap-2 md:justify-start hover:text-plum transition-colors"
                  >
                    <Phone className="h-4 w-4" /> {phone}
                  </a>
                </li>
              ) : null}
              <li>
                <a
                  href="mailto:support@avaterra-school.ru"
                  className="flex items-center justify-center gap-2 md:justify-start hover:text-plum transition-colors"
                >
                  <Mail className="h-4 w-4" /> support@avaterra-school.ru
                </a>
              </li>
              <li>
                <a
                  href={botDeepLink('site-footer', { ref: acqRef })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 md:justify-start hover:text-plum transition-colors"
                >
                  <FooterTelegramIcon className="h-4 w-4" /> Бот {TELEGRAM_BOT_USERNAME}
                </a>
              </li>
              {maxBotHref ? (
                <li>
                  <a
                    href={maxBotHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-2 md:justify-start hover:text-plum transition-colors"
                  >
                    <span className="inline-flex h-4 items-center text-[10px] font-bold leading-none" aria-hidden>
                      MAX
                    </span>{' '}
                    Бот в MAX
                  </a>
                </li>
              ) : null}
              {op.address ? (
                <li className="flex items-center justify-center gap-2 md:justify-start">
                  <MapPin className="h-4 w-4" /> {op.address}
                </li>
              ) : null}
            </ul>
          </div>
          <div>
            <Link href="#pricing" className={cn(buttonVariants({ variant: 'landingRose' }))}>
              Купить курс
            </Link>
            <nav
              className="mt-4 flex flex-wrap justify-center md:justify-start gap-x-4 gap-y-2 text-xs text-[var(--text-soft)]"
              aria-label="Разделы сайта"
            >
              <Link href="/" className="hover:text-plum transition-colors">
                Главная
              </Link>
              <Link href="/course/navyki-myshechnogo-testirovaniya" className="hover:text-plum transition-colors">
                Курс «{courseIntro.title}»
              </Link>
              <Link href="/services" className="hover:text-plum transition-colors">
                Тарифы и услуги
              </Link>
              <Link href="/about" className="hover:text-plum transition-colors">
                О мастере
              </Link>
              <Link href="/blog" className="hover:text-plum transition-colors">
                Блог
              </Link>
              <Link href="/faq" className="hover:text-plum transition-colors">
                Вопросы и ответы
              </Link>
              <Link href="/glossary" className="hover:text-plum transition-colors">
                Глоссарий
              </Link>
              <Link href="/obuchenie-kineziologii-onlajn" className="hover:text-plum transition-colors">
                Кинезиология онлайн
              </Link>
              <Link href="/contacts" className="hover:text-plum transition-colors">
                Контакты
              </Link>
              <Link href="/oferta" className="hover:text-plum transition-colors">
                Оферта
              </Link>
              <Link href="/privacy" className="hover:text-plum transition-colors">
                Политика ПДн
              </Link>
              <Link href="/pd-consent" className="hover:text-plum transition-colors">
                Согласие ПДн
              </Link>
            </nav>
          </div>
        </div>
        <p className="mt-8 pt-6 border-t border-[var(--border)] text-center text-xs text-[var(--text-soft)]">
          <Link href="/oferta" className="hover:text-plum transition-colors">
            {SELLER_FOOTER_LINE}
          </Link>
        </p>
        <p className="mt-2 text-center text-xs text-[var(--text-soft)]">{op.footerLine}</p>
      </div>
    </footer>
  );
}
