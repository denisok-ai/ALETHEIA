/**
 * Чистые функции еженедельной публичной SEO-проверки («понедельник» цикла v2,
 * docs/МЕТОДИКА-SEO-ЦИКЛ-v2-2026-12-06.md, разделы 1–2): разбор robots.txt и sitemap,
 * проверки страницы по HTML, YMYL-классификация, коммерческие факторы, сборка Markdown-отчёта.
 * Без сети и без зависимостей от Next/БД; сеть — в scripts/seo-weekly-check.ts.
 */

export type Status = 'OK' | 'WARN' | 'FAIL';

// ───────────────────────── HTML-помощники ─────────────────────────

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  laquo: '«',
  raquo: '»',
  mdash: '—',
  ndash: '–',
  hellip: '…',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** HTML без script/style/noscript/template и комментариев. */
export function stripNonVisible(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
}

/** Видимый текст из фрагмента HTML: блочные теги → переводы строк, сущности раскрыты. */
export function htmlToText(html: string): string {
  return decodeEntities(
    stripNonVisible(html)
      .replace(
        /<\/?(p|div|li|ul|ol|h[1-6]|br|section|article|header|footer|tr|td|th|blockquote|main|nav)\b[^>]*>/gi,
        '\n'
      )
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t  ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * Содержимое `<main>` (null, если тега нет). Скрипты и стили вырезаются позже, в htmlToText.
 * Next.js при стриминге (Suspense) кладёт готовые куски страницы в скрытые `<div hidden id="S:n">`
 * после `</main>`, а в самом `<main>` остаются пустые заглушки; браузер переносит их скриптом.
 * Поэтому к `<main>` добавляются такие куски, идущие после него (шапка S:0 стоит до `<main>`).
 */
export function extractMainHtml(html: string): string | null {
  const m = html.match(/<main[\s>][\s\S]*<\/main\s*>/i);
  if (!m || m.index === undefined) return null;
  const tail = html.slice(m.index + m[0].length);
  const streamed = tail.search(/<div hidden(?:=""|=true)? id="S:\d+"/i);
  return streamed >= 0 ? m[0] + tail.slice(streamed) : m[0];
}

export function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
}

function parseAttrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? '');
  }
  return out;
}

function metaContent(html: string, names: string[]): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    if (a.name && names.includes(a.name.toLowerCase()) && a.content !== undefined) out.push(a.content);
  }
  return out;
}

export function extractTitle(html: string): string | null {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : null;
}

export function extractCanonical(html: string): string | null {
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    if (a.rel && a.rel.toLowerCase().split(/\s+/).includes('canonical') && a.href) return a.href;
  }
  return null;
}

/** Адрес без хвостового слэша (кроме корня) — для сравнения canonical с URL. */
export function normalizeUrl(u: string): string {
  return u.replace(/#.*$/, '').replace(/\/+$/, '');
}

// ───────────────────────── robots.txt ─────────────────────────

export interface RobotsResult {
  issues: string[];
  hasSitemap: boolean;
  starDisallowAll: boolean;
  apiClosed: boolean;
  apiOgAllowed: boolean;
}

/** Группа `User-Agent: *` — правила Allow/Disallow. */
export function checkRobots(text: string): RobotsResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter(Boolean);
  const star: { allow: string[]; disallow: string[] } = { allow: [], disallow: [] };
  let hasSitemap = false;
  let inStar = false;
  let prevWasUa = false;
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === 'sitemap') {
      hasSitemap = true;
    } else if (key === 'user-agent') {
      // подряд идущие User-Agent образуют одну группу
      inStar = prevWasUa ? inStar || val === '*' : val === '*';
      prevWasUa = true;
      continue;
    } else if (inStar && key === 'disallow') star.disallow.push(val);
    else if (inStar && key === 'allow') star.allow.push(val);
    prevWasUa = false;
  }
  const starDisallowAll = star.disallow.includes('/');
  const apiClosed = star.disallow.includes('/api/') || star.disallow.includes('/api');
  const apiOgAllowed = star.allow.includes('/api/og/');
  const issues: string[] = [];
  if (starDisallowAll) issues.push('для User-Agent: * стоит Disallow: / — сайт закрыт от индексации');
  if (!hasSitemap) issues.push('нет строки Sitemap:');
  if (!apiClosed) issues.push('/api/ не закрыт для *');
  if (!apiOgAllowed) issues.push('/api/og/ не разрешён для * (OG-карточки)');
  return { issues, hasSitemap, starDisallowAll, apiClosed, apiOgAllowed };
}

// ───────────────────────── sitemap ─────────────────────────

export interface SitemapEntry {
  loc: string;
  /** Дата YYYY-MM-DD (из `<lastmod>`), null, если lastmod нет или он не разбирается. */
  lastmod: string | null;
}

/** Записи `<url>` с lastmod из текста `<urlset>`. */
export function parseUrlset(xml: string): SitemapEntry[] {
  const out: SitemapEntry[] = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/)?.[1];
    if (!loc) continue;
    const lm = m[1].match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/)?.[1];
    const d = lm && /^\d{4}-\d{2}-\d{2}/.test(lm) ? lm.slice(0, 10) : null;
    out.push({ loc: decodeEntities(loc), lastmod: d });
  }
  return out;
}

export type PageType = 'blog' | 'glossary' | 'services' | 'temy' | 'course' | 'static';

/** Тип страницы — по первому сегменту пути; всё остальное (включая главную) — static. */
export function pageType(url: string): PageType {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    /* url уже путь */
  }
  const first = path.split('/').filter(Boolean)[0] ?? '';
  return (['blog', 'glossary', 'services', 'temy', 'course'] as const).find((t) => t === first) ?? 'static';
}

export interface LastmodStats {
  total: number;
  withoutLastmod: number;
  byDate: Record<string, number>;
  last7days: number;
  /** Доля самой частой даты (0..1) — признак массового сдвига. */
  topShare: number;
}

export function lastmodStats(entries: SitemapEntry[], now: Date): LastmodStats {
  const byDate: Record<string, number> = {};
  let without = 0;
  let last7 = 0;
  const border = now.getTime() - 7 * 86_400_000;
  for (const e of entries) {
    if (!e.lastmod) {
      without++;
      continue;
    }
    byDate[e.lastmod] = (byDate[e.lastmod] ?? 0) + 1;
    if (Date.parse(`${e.lastmod}T23:59:59Z`) >= border) last7++;
  }
  const top = Math.max(0, ...Object.values(byDate));
  return {
    total: entries.length,
    withoutLastmod: without,
    byDate,
    last7days: last7,
    topShare: entries.length ? top / entries.length : 0,
  };
}

export function countByType(urls: string[]): Record<PageType, number> {
  const out: Record<PageType, number> = { blog: 0, glossary: 0, services: 0, temy: 0, course: 0, static: 0 };
  for (const u of urls) out[pageType(u)]++;
  return out;
}

// ───────────────────────── YMYL ─────────────────────────

export type YmylKind = 'утверждение' | 'оговорка' | 'запрещённое';

export interface YmylHit {
  word: string;
  kind: YmylKind;
  sentence: string;
  /** Номер предложения в тексте страницы (одинаковые предложения различаются). */
  sentenceNo: number;
}

// Границы слов — через \p{L} (в JS \b с кириллицей не работает).
const L = '[\\p{L}]';
const START = '(?<![\\p{L}])';
const YMYL_STEMS = ['вылеч', 'леч', 'исцел', 'диагноз', 'диагностик', 'болезн', 'заболеван', 'терапи', 'гарант'];
const YMYL_RE = new RegExp(`${START}(?:${YMYL_STEMS.join('|')})${L}*`, 'giu');
const FORBIDDEN_RE = new RegExp(`${START}калибровк${L}*`, 'giu');
const DISCLAIMER_RE = new RegExp(
  `${START}(?:(?:не|ни|нельзя|без|вместо)(?!${L})|(?:заменя|врач|медицин|психотерапевт|специалист|никак|миф)${L}*)`,
  'iu'
);

/** Предложения: по знакам конца и переводам строк. */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Находит в тексте слова-триггеры. Предложение с отрицанием или отсылкой к врачу — «оговорка»,
 * иначе «утверждение»; «калибровк*» — всегда «запрещённое» (слово запрещено правилами школы).
 */
export function classifyYmyl(text: string): YmylHit[] {
  const hits: YmylHit[] = [];
  for (const [sentenceNo, sentence] of splitSentences(text).entries()) {
    for (const m of sentence.matchAll(FORBIDDEN_RE)) {
      hits.push({ word: m[0].toLowerCase(), kind: 'запрещённое', sentence, sentenceNo });
    }
    const disclaimer = DISCLAIMER_RE.test(sentence);
    for (const m of sentence.matchAll(YMYL_RE)) {
      // «исцеление» в кавычках «…» — критика обещаний, то есть оговорка
      const quoted =
        /^исцелени/i.test(m[0]) &&
        (sentence.slice(0, m.index).match(/«/g) ?? []).length > (sentence.slice(0, m.index).match(/»/g) ?? []).length;
      hits.push({
        word: m[0].toLowerCase(),
        kind: disclaimer || quoted ? 'оговорка' : 'утверждение',
        sentence,
        sentenceNo,
      });
    }
  }
  return hits;
}

// ───────────────────────── цены ─────────────────────────

/** Числа из `"price"` во всех JSON-LD блоках страницы. */
export function extractJsonLdPrices(html: string): number[] {
  const out: number[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (k === 'price') {
          const n = Number(String(x).replace(/\s/g, '').replace(',', '.'));
          if (Number.isFinite(n)) out.push(n);
        } else walk(x);
      }
    }
  };
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1]));
    } catch {
      for (const p of m[1].matchAll(/"price"\s*:\s*"?([\d.,]+)"?/g)) out.push(Number(p[1].replace(',', '.')));
    }
  }
  return [...new Set(out)];
}

/** Цены «N ₽» / «N руб.» из видимого текста. */
export function extractTextPrices(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/(\d[\d\s  ]*)\s*(?:₽|руб)/giu)) {
    const n = Number(m[1].replace(/[\s  ]/g, ''));
    if (Number.isFinite(n)) out.add(n);
  }
  return [...out];
}

// ───────────────────────── страница ─────────────────────────

export interface PageAnalysis {
  title: string | null;
  description: string | null;
  canonical: string | null;
  noindex: boolean;
  words: number;
  /** Тонкая страница: 50–149 слов в <main> (WARN, не ошибка). */
  thin: boolean;
  hasMain: boolean;
  mainText: string;
  prices: { jsonLd: number[]; text: number[] };
  issues: string[];
}

/**
 * Доля слов страницы, видимых без JavaScript. React отдаёт содержимое <Suspense> в конце документа
 * внутри <div hidden id="S:n"> и показывает его скриптом; робот без JS видит только то, что выше.
 */
export function visibleWithoutJsShare(html: string): number {
  const body = html.slice(Math.max(0, html.search(/<body[\s>]/i)));
  const hiddenAt = body.search(/<div hidden(?:="")? id="S:/);
  if (hiddenAt < 0) return 1;
  const total = countWords(htmlToText(body));
  return total ? countWords(htmlToText(body.slice(0, hiddenAt))) / total : 1;
}

export function analyzePageHtml(html: string, url: string): PageAnalysis {
  const issues: string[] = [];
  const title = extractTitle(html);
  const description = metaContent(html, ['description'])[0] ?? null;
  const canonical = extractCanonical(html);
  const noindex = metaContent(html, ['robots', 'googlebot', 'yandex', 'bingbot']).some((c) => /noindex/i.test(c));
  const mainHtml = extractMainHtml(html);
  const mainText = mainHtml ? htmlToText(mainHtml) : '';
  const words = countWords(mainText);

  if (noindex) issues.push('meta robots noindex');
  if (!canonical) issues.push('нет canonical');
  else if (normalizeUrl(canonical) !== normalizeUrl(url)) issues.push(`canonical ≠ URL (${canonical})`);
  if (!title) issues.push('нет title');
  else if ((title.match(/аватерра/gi) ?? []).length >= 2) issues.push(`бренд в title дважды («${title}»)`);
  if (description === null || description.trim() === '') issues.push('нет meta description');
  else if (description.length < 50 || description.length > 170) {
    issues.push(`description ${description.length} симв. (нужно 50–170)`);
  }
  if ((html.match(/<main[\s>]/gi) ?? []).length > 1) issues.push('несколько <main> на странице');
  if (!mainHtml) issues.push('нет <main>');
  else if (words < 50) issues.push(`в <main> ${words} слов (<50: контент не в HTML)`);

  const visible = visibleWithoutJsShare(html);
  if (visible < 0.8)
    issues.push(`без JavaScript видно ${Math.round(visible * 100)}% текста (остальное в <div hidden>)`);

  return {
    title,
    description,
    canonical,
    noindex,
    words,
    thin: !!mainHtml && words >= 50 && words < 150,
    hasMain: !!mainHtml,
    mainText,
    prices: {
      jsonLd: extractJsonLdPrices(html),
      text: extractTextPrices(htmlToText(html.replace(/<head[\s\S]*?<\/head>/i, ' '))),
    },
    issues,
  };
}

/** WARN для /course/* и /services/*: в JSON-LD есть ненулевая цена, а в тексте её нет. */
export function priceMismatch(url: string, prices: { jsonLd: number[]; text: number[] }): string | null {
  const t = pageType(url);
  if (t !== 'course' && t !== 'services') return null;
  const missing = prices.jsonLd.filter((p) => p > 0 && !prices.text.includes(p));
  return missing.length ? `в JSON-LD цена ${missing.join(', ')}, в тексте её нет` : null;
}

// ───────────────────────── коммерческие факторы ─────────────────────────

export interface CommercialFacts {
  inn: boolean;
  ogrn: boolean;
  oferta: boolean;
  privacy: boolean;
  tel: boolean;
  reviews: boolean;
}

export function commercialFacts(html: string): CommercialFacts {
  const text = htmlToText(html.replace(/<head[\s\S]*?<\/head>/i, ' '));
  const hasHref = (re: RegExp) => new RegExp(`href=["'][^"']*${re.source}`, 'i').test(html);
  return {
    inn: new RegExp(`${START}ИНН(?!${L})`, 'u').test(text),
    ogrn: new RegExp(`${START}ОГРН`, 'u').test(text),
    oferta: hasHref(/\/oferta/),
    privacy: hasHref(/\/privacy/),
    tel: /href=["']tel:/i.test(html),
    reviews: /\bid=["']reviews["']/i.test(html),
  };
}

// ───────────────────────── отчёт ─────────────────────────

export interface CheckRow {
  name: string;
  status: Status;
  figures: string;
  /** Подробности для WARN/FAIL. */
  details: string[];
}

export interface PageRow {
  url: string;
  status: number | null;
  issues: string[];
  words: number;
  thin: boolean;
  ymyl: YmylHit[];
  priceWarn: string | null;
}

export function worstStatus(rows: { status: Status }[]): Status {
  if (rows.some((r) => r.status === 'FAIL')) return 'FAIL';
  if (rows.some((r) => r.status === 'WARN')) return 'WARN';
  return 'OK';
}

export interface YmylSummary {
  total: number;
  claims: { url: string; sentence: string; word: string }[];
  forbidden: { url: string; sentence: string; word: string }[];
  /** Страницы, где оговорка встречается ≥4 раз. */
  repeated: { url: string; count: number }[];
}

export function summarizeYmyl(pages: { url: string; ymyl: YmylHit[] }[], repeatThreshold = 4): YmylSummary {
  const s: YmylSummary = { total: 0, claims: [], forbidden: [], repeated: [] };
  for (const p of pages) {
    s.total += p.ymyl.length;
    for (const h of p.ymyl) {
      if (h.kind === 'утверждение') s.claims.push({ url: p.url, sentence: h.sentence, word: h.word });
      else if (h.kind === 'запрещённое') s.forbidden.push({ url: p.url, sentence: h.sentence, word: h.word });
    }
    // повторы считаем по предложениям, а не по словам
    const disclaimers = new Set(p.ymyl.filter((h) => h.kind === 'оговорка').map((h) => h.sentenceNo)).size;
    if (disclaimers >= repeatThreshold) s.repeated.push({ url: p.url, count: disclaimers });
  }
  return s;
}

const esc = (s: string) => s.replace(/\|/g, '\\|');

export function renderReport(opts: {
  base: string;
  date: string;
  rows: CheckRow[];
  ymyl: YmylSummary;
  requests: number;
}): string {
  const { rows, ymyl } = opts;
  const total = worstStatus(rows);
  const fails = rows.filter((r) => r.status === 'FAIL').length;
  const warns = rows.filter((r) => r.status === 'WARN').length;
  const out: string[] = [];
  out.push(`# Еженедельная публичная проверка ${opts.base} — ${opts.date}`, '');
  out.push('## Сводка', '');
  out.push(
    `- Итог: **${total}** (FAIL — ${fails}, WARN — ${warns}, проверок — ${rows.length}); запросов к сайту: ${opts.requests}.`
  );
  out.push(
    `- YMYL: вхождений ${ymyl.total}, утверждений ${ymyl.claims.length}, запрещённых слов ${ymyl.forbidden.length}.`,
    ''
  );
  out.push('## Проверки', '');
  out.push('| Проверка | Итог | Цифры |', '| --- | --- | --- |');
  for (const r of rows) out.push(`| ${esc(r.name)} | ${r.status} | ${esc(r.figures)} |`);
  out.push('');
  const bad = rows.filter((r) => r.status !== 'OK');
  if (bad.length) {
    out.push('## Детали по WARN и FAIL', '');
    for (const r of bad) {
      out.push(`### ${r.name} — ${r.status}`, '');
      for (const d of r.details) out.push(`- ${d}`);
      out.push('');
    }
  }
  out.push('## YMYL', '');
  if (ymyl.forbidden.length) {
    out.push('Запрещённое слово «калибровка» (говорить «сверка баланса»):', '');
    for (const f of ymyl.forbidden) out.push(`- ${f.url} — ${f.sentence}`);
    out.push('');
  }
  if (ymyl.claims.length) {
    out.push('Утверждения (нужен взгляд человека):', '');
    for (const c of ymyl.claims) out.push(`- ${c.url} — ${c.sentence}`);
    out.push('');
  } else out.push('Утверждений, похожих на медицинские обещания, нет.', '');
  if (ymyl.repeated.length) {
    out.push('Оговорка повторяется ≥4 раз (перегруз):', '');
    for (const r of ymyl.repeated) out.push(`- ${r.url} — ${r.count}`);
    out.push('');
  }
  return out.join('\n');
}
