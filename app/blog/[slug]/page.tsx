import { hubForPost } from '@/lib/content/topic-hubs';
import { EDITORIAL_BYLINE, isEditorialArticle } from '@/lib/content/blog-bylines';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import { BlogArticleCourseLinks } from '@/components/BlogArticleCourseLinks';
import { CourseCheckoutCTA } from '@/components/CourseCheckoutCTA';
import { TelegramPromo } from '@/components/TelegramPromo';
import { JsonLdBlogArticle } from '@/components/JsonLdBlogArticle';
import { JsonLdBreadcrumbList } from '@/components/JsonLdBreadcrumbList';
import { KB_REVISED, blogModifiedAt } from '@/lib/content/kb-revisions';
import { articleDates, formatArticleDate } from '@/lib/content/article-dates';
import { articleTerms } from '@/lib/content/article-terms';
import { findGlossaryTerms } from '@/lib/content/glossary-links';
import { currentAcqRef } from '@/lib/social/current-ref';
import { getBlogPostBySlug, getPublishedBlogPosts } from '@/lib/content/blog-posts';
import { computeRelated } from '@/lib/content/blog-related';
import { getSystemSettings } from '@/lib/settings';
import { normalizeSiteUrl } from '@/lib/site-url';

type Props = { params: Promise<{ slug: string }> };

const blogMarkdownClassName =
  'mt-6 text-[var(--text)] leading-[var(--leading-body)] [&>h2]:mt-10 [&>h2]:font-heading [&>h2]:text-2xl [&>h2]:font-semibold [&>h2]:text-[var(--text)] [&>h2]:first:mt-0 [&>h3]:mt-8 [&>h3]:mb-2 [&>h3]:font-heading [&>h3]:text-xl [&>h3]:font-semibold [&>h3]:text-[var(--text)] [&>p]:mt-0 [&>p]:leading-relaxed [&>p+p]:mt-4 [&>ul]:my-4 [&>ul]:ml-5 [&>ul]:list-disc [&>ul]:space-y-2 [&>ul>li]:text-[var(--text-muted)] [&>hr]:my-10 [&>hr]:border-0 [&>hr]:border-t [&>hr]:border-[var(--border)] [&_strong]:font-semibold [&_strong]:text-[var(--text)]';

export async function generateStaticParams() {
  const posts = await getPublishedBlogPosts();
  return posts.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const { slug } = params;
  const post = await getBlogPostBySlug(slug);
  // notFound() здесь не даёт 404: layout стримит children, статус 200 уходит раньше. Настоящий 404 — в proxy.ts.
  if (!post) notFound();

  const settings = await getSystemSettings();
  const base = normalizeSiteUrl(settings.site_url || 'https://avaterra-school.ru').replace(/\/$/, '');
  const canonical = `${base}/blog/${slug}`;
  const ogPath = post.ogImage;
  const ogImageAbs = `${base}${ogPath}`;

  return {
    // Бренд добавит шаблон layout — иначе двойной суффикс
    title: post.title,
    description: post.description,
    alternates: { canonical },
    openGraph: {
      title: post.title,
      description: post.description,
      url: canonical,
      type: 'article',
      locale: 'ru_RU',
      publishedTime: post.publishedAt,
      modifiedTime: blogModifiedAt(post.slug, post.publishedAt, post.updatedAt),
      images: [{ url: ogImageAbs, width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description: post.description,
      images: [ogImageAbs],
    },
    robots: { index: true, follow: true },
  };
}

export default async function BlogArticlePage(props: Props) {
  const params = await props.params;
  const { slug } = params;
  const post = await getBlogPostBySlug(slug);
  if (!post) notFound();
  const acqRef = await currentAcqRef();
  const body = post.body;
  const editorial = isEditorialArticle(slug);
  const hub = hubForPost(slug);

  const settings = await getSystemSettings();
  const base = normalizeSiteUrl(settings.site_url || 'https://avaterra-school.ru').replace(/\/$/, '');
  const pageUrl = `${base}/blog/${slug}`;
  const ogPath = post.ogImage;
  const imageUrlAbs = `${base}${ogPath}`;
  const dates = articleDates({
    publishedAt: post.publishedAt,
    updatedAt: post.updatedAt,
    kbRevised: KB_REVISED[slug],
  });
  const publishedLabel = formatArticleDate(dates.published);
  const updatedLabel = formatArticleDate(dates.modified);

  /**
   * «Читайте также» — тематическая перелинковка (topical authority, SEO-2026):
   * сперва статьи той же темы, затем добор соседями по ленте для полноты обхода.
   * Логика в lib/content/blog-related.ts (покрыта тестами).
   */
  const all = await getPublishedBlogPosts();
  const related = computeRelated(slug, all, 3);

  // Термины глоссария, упомянутые в статье, — перелинковка статья → глоссарий
  // (lib/content/glossary-links.ts, покрыто тестами).
  const bodyText = body.kind === 'markdown' ? body.markdown : body.paragraphs.join('\n');
  const terms = findGlossaryTerms(bodyText);
  // Термины по теме статьи — связь из глоссария и кластер (lib/content/article-terms.ts, с тестами).
  const relatedTerms = articleTerms(slug, bodyText);

  return (
    <>
      <JsonLdBreadcrumbList
        items={[
          { name: 'Главная', url: `${base}/` },
          { name: 'Блог', url: `${base}/blog` },
          ...(hub ? [{ name: hub.label, url: `${base}/temy/${hub.slug}` }] : []),
          { name: post.title, url: pageUrl },
        ]}
      />
      <JsonLdBlogArticle
        headline={post.h1}
        description={post.description}
        pageUrl={pageUrl}
        datePublished={dates.published}
        dateModified={dates.modified}
        imageUrl={imageUrlAbs}
        editorial={editorial}
      />
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-20 font-body md:pt-24">
        <nav className="mb-6 text-sm text-[var(--text-muted)]">
          <Link href="/" className="hover:text-plum">
            Главная
          </Link>
          <span className="mx-2" aria-hidden>
            /
          </span>
          <Link href="/blog" className="hover:text-plum">
            Блог
          </Link>
          <span className="mx-2" aria-hidden>
            /
          </span>
          {hub ? (
            <Link href={`/temy/${hub.slug}`} className="hover:text-plum">
              {hub.label}
            </Link>
          ) : (
            <span className="text-[var(--text)] line-clamp-1">Статья</span>
          )}
        </nav>

        <article className="max-w-[var(--prose-max-width)]">
          <h1 className="font-heading text-3xl font-semibold leading-tight text-[var(--text)] sm:text-4xl">
            {post.h1}
          </h1>
          <p className="mt-2 text-sm text-[var(--text-soft)]">
            Опубликовано: <time dateTime={dates.published}>{publishedLabel}</time>
            {dates.showUpdated ? (
              <>
                {' · '}Обновлено: <time dateTime={dates.modified}>{updatedLabel}</time>
              </>
            ) : null}
            {' · '}Автор:{' '}
            <Link href="/about" rel="author" className="text-plum underline-offset-2 hover:underline">
              {editorial ? EDITORIAL_BYLINE : 'Татьяна Стрельцова'}
            </Link>
          </p>
          {/* Иллюстрация статьи. Показываем coverImage, а не ogImage: последняя —
              карточка для соцсетей с текстом поверх, в теле статьи неуместна. */}
          {post.coverImage ? (
            <div className="mt-6 overflow-hidden rounded-2xl border border-[var(--border)]">
              <Image
                src={post.coverImage}
                alt={post.h1}
                width={1200}
                height={800}
                sizes="(max-width: 768px) 100vw, 720px"
                className="h-auto w-full object-cover"
                priority
              />
            </div>
          ) : null}
          {body.kind === 'markdown' ? (
            <div className={blogMarkdownClassName}>
              <ReactMarkdown
                components={{
                  a({ href, children }) {
                    if (href?.startsWith('/')) {
                      return (
                        <Link href={href} className="font-medium text-plum underline-offset-2 hover:underline">
                          {children}
                        </Link>
                      );
                    }
                    return (
                      <a
                        href={href}
                        className="font-medium text-plum underline-offset-2 hover:underline"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {children}
                      </a>
                    );
                  },
                }}
              >
                {body.markdown}
              </ReactMarkdown>
            </div>
          ) : (
            <div className="mt-6 space-y-4 leading-[var(--leading-body)] text-[var(--text)]">
              {body.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          )}
          <BlogArticleCourseLinks slug={slug} />
          <p className="mt-6 text-sm text-[var(--text-muted)]">
            <Link href="/faq" className="text-plum underline-offset-2 hover:underline">
              Частые вопросы о практикуме и подходе
            </Link>
          </p>
        </article>

        {terms.length > 0 ? (
          <aside className="mt-10" aria-labelledby="article-terms">
            <h2 id="article-terms" className="font-heading text-lg font-semibold text-[var(--text)]">
              Термины из статьи
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {terms.map((t) => (
                <li key={t.slug}>
                  <Link
                    href={`/glossary/${t.slug}`}
                    title={t.short}
                    className="inline-block rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm text-plum hover:border-plum"
                  >
                    {t.term}
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}

        {relatedTerms.length > 0 ? (
          <aside className="mt-10" aria-labelledby="article-related-terms">
            <h2 id="article-related-terms" className="font-heading text-lg font-semibold text-[var(--text)]">
              Термины по теме
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {relatedTerms.map((t) => (
                <li key={t.slug}>
                  <Link
                    href={`/glossary/${t.slug}`}
                    title={t.short}
                    className="inline-block rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm text-plum hover:border-plum"
                  >
                    {t.term}
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}

        {related.length > 0 ? (
          <aside className="mt-12 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-soft)]">
            <h2 className="font-heading text-lg font-semibold text-[var(--text)]">Читайте также</h2>
            <ul className="mt-4 space-y-3">
              {related.map((r) => (
                <li key={r.slug}>
                  <Link href={`/blog/${r.slug}`} className="text-plum hover:underline">
                    {r.title}
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}

        <div className="mt-10">
          {/* Метка со слагом статьи: в CRM видно, какой текст привёл человека. */}
          <TelegramPromo variant="card" source={`blog-${slug}`} acqRef={acqRef} />
        </div>

        <div className="mt-10">
          <CourseCheckoutCTA />
        </div>
      </div>
    </>
  );
}
