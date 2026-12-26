/**
 * Еженедельная публичная SEO-проверка («понедельник» цикла v2): robots, sitemap, шаблоны страниц,
 * боты, YMYL, коммерческие факторы, цены. Только публичный GET, пауза ≥300 мс, ≤300 запросов.
 * Логика — в lib/seo/weekly-check.ts (юнит-тесты), здесь только сеть и сборка отчёта.
 *
 * Запуск: npx tsx scripts/seo-weekly-check.ts [https://avaterra-school.ru] [--out отчёт.md] [--json данные.json]
 * Код выхода 1, если есть FAIL.
 */
import { writeFileSync } from 'node:fs';
import { extractSitemapLocs, isSitemapIndex } from '../lib/seo/sitemap-read';
import {
  analyzePageHtml,
  checkRobots,
  commercialFacts,
  countByType,
  extractTitle,
  lastmodStats,
  normalizeUrl,
  parseUrlset,
  priceMismatch,
  renderReport,
  classifyYmyl,
  summarizeYmyl,
  type CheckRow,
  type CommercialFacts,
  type PageRow,
  type SitemapEntry,
} from '../lib/seo/weekly-check';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? null) : null;
};
const flagValues = new Set([flag('--out'), flag('--json')].filter(Boolean));
const BASE = (args.find((a) => !a.startsWith('--') && !flagValues.has(a)) ?? 'https://avaterra-school.ru').replace(
  /\/$/,
  ''
);

const MAX_REQUESTS = 300;
const PAUSE_MS = 300;
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const BOTS: Record<string, string> = {
  Googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  YandexBot: 'Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)',
  bingbot: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  GPTBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot',
  'OAI-SearchBot':
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
  PerplexityBot:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  'Claude-SearchBot':
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)',
};

let requests = 0;
let lastAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Resp {
  status: number | null;
  text: string;
  xRobots: string | null;
}

async function get(url: string, ua = BROWSER_UA): Promise<Resp> {
  if (requests >= MAX_REQUESTS) throw new Error(`превышен лимит ${MAX_REQUESTS} запросов`);
  const wait = lastAt + PAUSE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  requests++;
  lastAt = Date.now();
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': ua, Accept: 'text/html,application/xml,text/plain;q=0.9,*/*;q=0.8' },
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    return { status: res.status, text: await res.text(), xRobots: res.headers.get('x-robots-tag') };
  } catch (e) {
    return { status: null, text: String((e as Error).message), xRobots: null };
  }
}

const fmtDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

async function main() {
  const rows: CheckRow[] = [];
  const raw: Record<string, unknown> = { base: BASE, startedAt: new Date().toISOString() };

  // 1. robots.txt
  const robots = await get(`${BASE}/robots.txt`);
  const rb = checkRobots(robots.text);
  const robotsIssues = robots.status === 200 ? rb.issues : [`статус ${robots.status}`, ...rb.issues];
  rows.push({
    name: 'robots.txt',
    status: robotsIssues.length ? 'FAIL' : 'OK',
    figures:
      robots.status === 200
        ? `200; для * сайт открыт=${!rb.starDisallowAll}, /api/ закрыт=${rb.apiClosed}, /api/og/ разрешён=${rb.apiOgAllowed}, Sitemap=${rb.hasSitemap}`
        : `статус ${robots.status}`,
    details: robotsIssues,
  });
  raw.robots = rb;

  // 2. sitemap (индекс → дочерние карты)
  const perFile: { file: string; entries: SitemapEntry[] }[] = [];
  const sitemapIssues: string[] = [];
  const index = await get(`${BASE}/sitemap.xml`);
  if (index.status !== 200) sitemapIssues.push(`/sitemap.xml: статус ${index.status}`);
  else if (!isSitemapIndex(index.text)) perFile.push({ file: 'sitemap.xml', entries: parseUrlset(index.text) });
  else {
    for (const loc of extractSitemapLocs(index.text)) {
      const r = await get(loc);
      if (r.status !== 200) sitemapIssues.push(`${loc}: статус ${r.status}`);
      else perFile.push({ file: loc.split('/').pop() ?? loc, entries: parseUrlset(r.text) });
    }
  }
  const seen = new Set<string>();
  const entries: SitemapEntry[] = [];
  for (const f of perFile) {
    for (const e of f.entries) if (!seen.has(e.loc)) (seen.add(e.loc), entries.push(e));
  }
  const urls = entries.map((e) => e.loc);
  const byType = countByType(urls);
  if (!urls.length) sitemapIssues.push('в sitemap нет ни одного URL');
  const offHost = urls.filter((u) => !u.startsWith(BASE));
  if (offHost.length) sitemapIssues.push(`URL с чужим хостом: ${offHost.slice(0, 3).join(', ')}`);
  rows.push({
    name: `sitemap (${perFile.length} файл.)`,
    status: sitemapIssues.length ? 'FAIL' : 'OK',
    figures: `${perFile.map((f) => `${f.file.replace(/\.xml$/, '')} ${f.entries.length}`).join(', ')}; уникальных URL ${urls.length}; по типам: ${Object.entries(
      byType
    )
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
    details: sitemapIssues,
  });

  // Без карты сайта проверять нечего: дальше все строки дали бы «OK» на нуле страниц (так было 14 и 21.12).
  if (!urls.length) {
    console.error(`Сайт не проверен: ${sitemapIssues.join('; ')}. Отчёт не создан.`);
    process.exit(2);
  }

  const lm = lastmodStats(entries, new Date());
  const lmDates = Object.entries(lm.byDate).sort((a, b) => b[1] - a[1]);
  const lmDetails: string[] = [];
  if (lm.withoutLastmod) lmDetails.push(`без lastmod: ${lm.withoutLastmod} URL`);
  if (urls.length > 10 && lm.topShare > 0.6)
    lmDetails.push(`${Math.round(lm.topShare * 100)}% URL с одной датой (${lmDates[0][0]}) — похоже на массовый сдвиг`);
  rows.push({
    name: 'lastmod',
    status: lmDetails.length ? 'WARN' : 'OK',
    figures: `${lmDates
      .slice(0, 6)
      .map(([d, n]) => `${fmtDate(d)} — ${n}`)
      .join(', ')}${lmDates.length > 6 ? `, ещё дат: ${lmDates.length - 6}` : ''}; за 7 дней: ${lm.last7days}`,
    details: lmDetails,
  });
  raw.sitemap = { perFile, byType, lastmod: lm };

  // 3. страницы
  const pages: PageRow[] = [];
  const rawPages: Record<string, unknown>[] = [];
  let homeHtml = '';
  let contactsHtml = '';
  let homeTitle: string | null = null;
  const prices: { url: string; jsonLd: number[]; text: number[] }[] = [];
  for (const url of urls) {
    const r = await get(url);
    const row: PageRow = { url, status: r.status, issues: [], words: 0, thin: false, ymyl: [], priceWarn: null };
    if (r.status !== 200) row.issues.push(`статус ${r.status}`);
    else {
      const a = analyzePageHtml(r.text, url);
      row.issues.push(...a.issues);
      if (r.xRobots && /noindex/i.test(r.xRobots)) row.issues.push('X-Robots-Tag noindex');
      row.words = a.words;
      row.thin = a.thin;
      row.ymyl = classifyYmyl(a.mainText);
      row.priceWarn = priceMismatch(url, a.prices);
      prices.push({ url, ...a.prices });
      const path = normalizeUrl(url).slice(BASE.length) || '/';
      if (path === '/') ((homeHtml = r.text), (homeTitle = a.title));
      if (path === '/contacts') contactsHtml = r.text;
    }
    pages.push(row);
    rawPages.push({ ...row, ymyl: row.ymyl.length });
  }
  const bad = pages.filter((p) => p.issues.length);
  rows.push({
    name: `${pages.length} URL: статус, noindex, canonical, title, description, текст в HTML`,
    status: bad.length ? 'FAIL' : 'OK',
    figures: `проблем ${bad.length}`,
    details: bad.map((p) => `${p.url} — ${p.issues.join('; ')}`),
  });
  const thin = pages.filter((p) => p.thin);
  rows.push({
    name: 'Тонкие страницы (50–149 слов в <main>)',
    status: thin.length ? 'WARN' : 'OK',
    figures: `страниц ${thin.length}`,
    details: thin.map((p) => `${p.url} — ${p.words} слов`),
  });

  // 4. боты
  const blogUrls = urls.filter((u) => /\/blog\/[^/]+/.test(u)).slice(0, 2);
  const botTargets = [homeHtml ? `${BASE}/` : urls[0], ...blogUrls].filter(Boolean) as string[];
  const botIssues: string[] = [];
  const botRaw: Record<string, unknown>[] = [];
  for (const target of botTargets) {
    for (const [bot, ua] of Object.entries(BOTS)) {
      const r = await get(target, ua);
      const title = r.status === 200 ? extractTitle(r.text) : null;
      botRaw.push({ target, bot, status: r.status, title });
      if (r.status !== 200) botIssues.push(`${bot} → ${target}: статус ${r.status}`);
      else {
        const ref = pages.find((p) => normalizeUrl(p.url) === normalizeUrl(target));
        const baseline = ref && target === `${BASE}/` ? homeTitle : null;
        if (baseline && title !== baseline) botIssues.push(`${bot} → ${target}: title отличается («${title}»)`);
      }
    }
    // title для всех ботов на одной странице должен совпадать между собой
    const titles = new Set(botRaw.filter((b) => b.target === target && b.status === 200).map((b) => b.title));
    if (titles.size > 1) botIssues.push(`${target}: у ботов разные title (${[...titles].join(' | ')})`);
  }
  rows.push({
    name: `Боты (${botTargets.length} стр., ${Object.keys(BOTS).length} User-Agent)`,
    status: botIssues.length ? 'FAIL' : 'OK',
    figures: botIssues.length ? `расхождений ${botIssues.length}` : 'все 200, title одинаковый',
    details: botIssues,
  });
  raw.bots = botRaw;

  // 5. YMYL
  const ymyl = summarizeYmyl(pages);
  const ymylStatus = ymyl.forbidden.length ? 'FAIL' : ymyl.claims.length ? 'WARN' : 'OK';
  rows.push({
    name: 'YMYL-скан',
    status: ymylStatus,
    figures: `${ymyl.total} вхождений, утверждений ${ymyl.claims.length}, «калибровк*» ${ymyl.forbidden.length}; оговорка ≥4 раз на ${ymyl.repeated.length} стр.${ymyl.repeated.length ? ` (${ymyl.repeated.map((r) => `${r.url.slice(BASE.length)} — ${r.count}`).join(', ')})` : ''}`,
    details: [
      ...ymyl.forbidden.map((f) => `запрещённое слово: ${f.url} — ${f.sentence}`),
      ...ymyl.claims.map((c) => `утверждение: ${c.url} — ${c.sentence}`),
    ],
  });

  // 6. коммерческие факторы
  const home: CommercialFacts | null = homeHtml ? commercialFacts(homeHtml) : null;
  const contacts: CommercialFacts | null = contactsHtml ? commercialFacts(contactsHtml) : null;
  const yn = (v: boolean) => (v ? 'есть' : 'нет');
  const legalDetails: string[] = [];
  for (const [label, f] of [
    ['главная', home],
    ['/contacts', contacts],
  ] as const) {
    if (!f) {
      legalDetails.push(`${label}: страница не загрузилась`);
      continue;
    }
    if (!f.inn) legalDetails.push(`${label}: нет ИНН`);
    if (!f.ogrn) legalDetails.push(`${label}: нет ОГРН`);
    if (!f.oferta) legalDetails.push(`${label}: нет ссылки на /oferta`);
    if (!f.privacy) legalDetails.push(`${label}: нет ссылки на /privacy`);
  }
  rows.push({
    name: 'Реквизиты, оферта, политика',
    status: legalDetails.length ? 'FAIL' : 'OK',
    figures: `главная: ИНН ${yn(!!home?.inn)}, ОГРН ${yn(!!home?.ogrn)}, /oferta ${yn(!!home?.oferta)}, /privacy ${yn(!!home?.privacy)}; /contacts: ИНН ${yn(!!contacts?.inn)}, ОГРН ${yn(!!contacts?.ogrn)}, /oferta ${yn(!!contacts?.oferta)}, /privacy ${yn(!!contacts?.privacy)}`,
    details: legalDetails,
  });
  const telOk = !!(home?.tel || contacts?.tel);
  rows.push({
    name: 'Контакты',
    status: telOk ? 'OK' : 'WARN',
    figures: `телефон (tel:): главная ${yn(!!home?.tel)}, /contacts ${yn(!!contacts?.tel)}`,
    details: telOk ? [] : ['нет ссылки href="tel:" ни на главной, ни на /contacts'],
  });
  rows.push({
    name: 'Отзывы',
    status: home?.reviews ? 'OK' : 'WARN',
    figures: `блок id="reviews": главная ${yn(!!home?.reviews)}, /contacts ${yn(!!contacts?.reviews)}`,
    details: home?.reviews ? [] : ['на главной нет блока id="reviews"'],
  });
  raw.commercial = { home, contacts };

  // 7. цены
  const priceWarns = pages.filter((p) => p.priceWarn);
  const withPrice = prices.filter((p) => p.jsonLd.length || p.text.length);
  rows.push({
    name: 'Цена: страница ↔ JSON-LD',
    status: priceWarns.length ? 'WARN' : 'OK',
    figures: `страниц с ценой ${withPrice.length}; расхождений на /course/* и /services/*: ${priceWarns.length}`,
    details: priceWarns.map((p) => `${p.url} — ${p.priceWarn}`),
  });
  raw.prices = prices;
  raw.pages = rawPages;
  raw.ymyl = ymyl;
  raw.rows = rows;
  raw.requests = requests;

  const date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' });
  const md = renderReport({ base: BASE, date, rows, ymyl, requests });
  const out = flag('--out');
  if (out) writeFileSync(out, md + '\n');
  else console.log(md);
  const json = flag('--json');
  if (json) writeFileSync(json, JSON.stringify(raw, null, 2) + '\n');
  if (out) console.log(`Отчёт: ${out} (запросов ${requests})`);

  process.exit(rows.some((r) => r.status === 'FAIL') ? 1 : 0);
}

main().catch((e) => {
  console.error('Сбой проверки:', e);
  process.exit(2);
});
