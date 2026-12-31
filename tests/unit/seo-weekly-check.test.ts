import { describe, it, expect } from 'vitest';
import {
  analyzePageHtml,
  checkRobots,
  classifyYmyl,
  commercialFacts,
  countByType,
  extractJsonLdPrices,
  extractTextPrices,
  lastmodStats,
  pageType,
  parseUrlset,
  priceMismatch,
  summarizeYmyl,
} from '@/lib/seo/weekly-check';

describe('classifyYmyl', () => {
  it('«Мы вас вылечим» — утверждение', () => {
    const h = classifyYmyl('Мы вас вылечим.');
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ word: 'вылечим', kind: 'утверждение' });
  });
  it('«Мы не лечим» — оговорка', () => {
    expect(classifyYmyl('Мы не лечим.')[0]).toMatchObject({ word: 'лечим', kind: 'оговорка' });
  });
  it('«калибровка» — запрещённое слово даже с отрицанием', () => {
    expect(classifyYmyl('Калибровка баланса')[0].kind).toBe('запрещённое');
    expect(classifyYmyl('Не нужна калибровка.')[0].kind).toBe('запрещённое');
  });
  it('кириллица в начале и в конце строки', () => {
    expect(classifyYmyl('лечение')[0]).toMatchObject({ word: 'лечение', kind: 'утверждение' });
    expect(classifyYmyl('Это гарантия')[0]).toMatchObject({ word: 'гарантия', kind: 'утверждение' });
    expect(classifyYmyl('без диагноза')[0]).toMatchObject({ kind: 'оговорка' });
  });
  it('не ловит корень внутри слова', () => {
    expect(classifyYmyl('Подлечим и перегарантируем')).toHaveLength(0);
  });
  it('отсылка к врачу — оговорка; «не» внутри слова — нет', () => {
    expect(classifyYmyl('Диагностика — дело врача.')[0].kind).toBe('оговорка');
    expect(classifyYmyl('Наша терапия решит всё, неделя')[0].kind).toBe('утверждение');
  });
  it('разбивает на предложения', () => {
    const h = classifyYmyl('Мы не лечим. Мы исцелим вас!');
    expect(h.map((x) => x.kind)).toEqual(['оговорка', 'утверждение']);
  });
});

describe('summarizeYmyl', () => {
  it('считает повторы оговорки ≥4', () => {
    const ymyl = classifyYmyl('Не лечим. Не лечим. Не лечим. Не лечим.');
    const s = summarizeYmyl([
      { url: '/a', ymyl },
      { url: '/b', ymyl: ymyl.slice(0, 2) },
    ]);
    expect(s.repeated).toEqual([{ url: '/a', count: 4 }]);
    expect(s.total).toBe(6);
  });
});

describe('checkRobots', () => {
  const ok = `User-Agent: *\nAllow: /\nAllow: /api/og/\nDisallow: /api/\n\nSitemap: https://x/sitemap.xml\n`;
  it('нормальный файл — без замечаний', () => {
    expect(checkRobots(ok).issues).toEqual([]);
  });
  it('Disallow: / для * — ошибка', () => {
    expect(checkRobots('User-agent: *\nDisallow: /\nSitemap: x').starDisallowAll).toBe(true);
  });
  it('правила других ботов не засчитываются за *', () => {
    const r = checkRobots('User-Agent: GPTBot\nDisallow: /\nUser-Agent: *\nAllow: /\nSitemap: x');
    expect(r.starDisallowAll).toBe(false);
    expect(r.apiClosed).toBe(false);
  });
});

describe('sitemap', () => {
  const xml = `<urlset><url><loc>https://a.ru/blog/x</loc><lastmod>2026-12-05T08:00:00.000Z</lastmod></url>
  <url><loc>https://a.ru/</loc></url><url><loc>https://a.ru/glossary/y</loc><lastmod>2026-10-01</lastmod></url></urlset>`;
  it('разбирает loc и lastmod', () => {
    expect(parseUrlset(xml)).toEqual([
      { loc: 'https://a.ru/blog/x', lastmod: '2026-12-05' },
      { loc: 'https://a.ru/', lastmod: null },
      { loc: 'https://a.ru/glossary/y', lastmod: '2026-10-01' },
    ]);
  });
  it('статистика lastmod', () => {
    const s = lastmodStats(parseUrlset(xml), new Date('2026-12-06T12:00:00Z'));
    expect(s.last7days).toBe(1);
    expect(s.withoutLastmod).toBe(1);
    expect(s.byDate['2026-10-01']).toBe(1);
  });
  it('типы страниц', () => {
    expect(pageType('https://a.ru/blog/x')).toBe('blog');
    expect(pageType('https://a.ru/')).toBe('static');
    expect(pageType('https://a.ru/about')).toBe('static');
    expect(countByType(['https://a.ru/temy/q', 'https://a.ru/course/z', 'https://a.ru/services']).temy).toBe(1);
  });
});

const words = (n: number) => Array.from({ length: n }, (_, i) => `слово${i}`).join(' ');
const page = (
  over: { title?: string; desc?: string; canon?: string; robots?: string; main?: string } = {}
) => `<html><head>
<title>${over.title ?? 'Тема | АВАТЕРРА'}</title>
<meta name="description" content="${over.desc ?? 'Описание страницы достаточной длины, чтобы пройти проверку в пятьдесят символов.'}">
${over.robots ? `<meta name="robots" content="${over.robots}">` : ''}
<link rel="canonical" href="${over.canon ?? 'https://a.ru/x'}">
<script>var a = "${words(300)}";</script></head>
<body><main>${over.main ?? `<p>${words(160)}</p>`}</main></body></html>`;

describe('analyzePageHtml', () => {
  it('чистая страница — без замечаний (скрипты не считаются словами)', () => {
    expect(analyzePageHtml(page(), 'https://a.ru/x').issues).toEqual([]);
  });
  it('находит noindex, чужой canonical, двойной бренд, короткий текст', () => {
    const r = analyzePageHtml(
      page({ robots: 'noindex, follow', canon: 'https://a.ru/y', title: 'АВАТЕРРА — АВАТЕРРА', main: '<p>мало</p>' }),
      'https://a.ru/x'
    );
    expect(r.issues.join('|')).toMatch(/noindex/);
    expect(r.issues.join('|')).toMatch(/canonical ≠ URL/);
    expect(r.issues.join('|')).toMatch(/дважды/);
    expect(r.issues.join('|')).toMatch(/слов/);
  });
  it('вложенный <main> — замечание', () => {
    const r = analyzePageHtml(page({ main: `<main>${words(60)}</main>` }), 'https://a.ru/x');
    expect(r.issues.join()).toMatch(/несколько <main>/);
  });
  it('description вне 50–170', () => {
    expect(analyzePageHtml(page({ desc: 'коротко' }), 'https://a.ru/x').issues.join()).toMatch(/description 7/);
  });
  it('canonical с косой чертой на корне равен URL без неё', () => {
    expect(analyzePageHtml(page({ canon: 'https://a.ru/' }), 'https://a.ru').issues.join()).not.toMatch(/canonical/);
  });
});

describe('стриминг Next.js', () => {
  it('текст из скрытых S:n после </main> учитывается, шапка до <main> — нет', () => {
    const html = `<body><div hidden id="S:0"><header>шапка шапка</header></div><main><template id="P:1"></template></main>
    <div hidden id="S:1"><p>${words(160)}</p></div><script>$RC("B:1","S:1")</script></body>`;
    const r = analyzePageHtml(html, 'https://a.ru/x');
    expect(r.words).toBe(160);
    expect(r.issues.join('|')).toMatch(/без JavaScript видно/);
  });
  it('текст в <main>, в скрытом блоке мелочь — замечания нет', () => {
    const html = `<body><main><p>${words(160)}</p></main><div hidden id="S:1"><a>ссылка</a></div></body>`;
    expect(analyzePageHtml(html, 'https://a.ru/x').issues.join('|')).not.toMatch(/без JavaScript/);
  });
});

describe('цены и коммерческие факторы', () => {
  const html = `<script type="application/ld+json">{"@type":"Course","offers":{"price":"5000","priceCurrency":"RUB"}}</script>`;
  it('цена из JSON-LD и из текста', () => {
    expect(extractJsonLdPrices(html)).toEqual([5000]);
    expect(extractTextPrices('Стоит 5 000 ₽ и 300 руб.')).toEqual([5000, 300]);
  });
  it('WARN для курса, если цены нет в тексте', () => {
    expect(priceMismatch('https://a.ru/course/z', { jsonLd: [5000], text: [] })).toMatch(/5000/);
    expect(priceMismatch('https://a.ru/course/z', { jsonLd: [5000], text: [5000] })).toBeNull();
    expect(priceMismatch('https://a.ru/blog/z', { jsonLd: [5000], text: [] })).toBeNull();
    expect(priceMismatch('https://a.ru/course/z', { jsonLd: [0], text: [] })).toBeNull();
  });
  it('реквизиты, ссылки, телефон, отзывы', () => {
    const f = commercialFacts(
      '<body><div id="reviews"></div><p>ИНН 123, ОГРН 456</p><a href="/oferta">о</a><a href="/privacy">п</a><a href="tel:+7">т</a></body>'
    );
    expect(f).toEqual({ inn: true, ogrn: true, oferta: true, privacy: true, tel: true, reviews: true });
    expect(commercialFacts('<p>нет</p>').inn).toBe(false);
  });
});

describe('правки: тонкие страницы, отсылки, повторы по предложениям', () => {
  it('<50 слов — ошибка, 50–149 — thin без ошибки, ≥150 — ни то ни другое', () => {
    const a = (n: number) => analyzePageHtml(page({ main: `<p>${words(n)}</p>` }), 'https://a.ru/x');
    expect(a(30).issues.join()).toMatch(/<50/);
    expect(a(30).thin).toBe(false);
    expect(a(100)).toMatchObject({ issues: [], thin: true });
    expect(a(150)).toMatchObject({ issues: [], thin: false });
  });
  it('«специалист*», «никак*», «миф*» — оговорка', () => {
    expect(classifyYmyl('Решения о лечении принимайте вместе со специалистами.')[0].kind).toBe('оговорка');
    expect(classifyYmyl('Никаких диагнозов.')[0].kind).toBe('оговорка');
    expect(classifyYmyl('Миф четвёртый: по тесту можно ставить диагнозы')[0].kind).toBe('оговорка');
    expect(classifyYmyl('Мы гарантируем результат.')[0].kind).toBe('утверждение');
  });
  it('«исцеления» в кавычках — оговорка, без кавычек — утверждение', () => {
    expect(classifyYmyl('Это лучше обещаний «исцеления».')[0].kind).toBe('оговорка');
    expect(classifyYmyl('Мы обещаем исцеление.')[0].kind).toBe('утверждение');
    expect(classifyYmyl('«Это» исцеление наступит.')[0].kind).toBe('утверждение');
  });
  it('повторы оговорки считаются по предложениям', () => {
    // 4 слова в одном предложении — это 1 повтор
    const one = classifyYmyl('Не лечим, не ставим диагнозов, не исцеляем и не даём гарантий.');
    expect(one.length).toBeGreaterThanOrEqual(4);
    expect(summarizeYmyl([{ url: '/a', ymyl: one }]).repeated).toEqual([]);
    const four = classifyYmyl('Не лечим. Не лечим! Не лечим? Не лечим.');
    expect(summarizeYmyl([{ url: '/a', ymyl: four }]).repeated).toEqual([{ url: '/a', count: 4 }]);
  });
});
