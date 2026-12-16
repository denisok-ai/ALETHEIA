/**
 * Первичная отправка всех публичных URL из sitemap.xml в IndexNow (Яндекс/Bing).
 * Запуск (локально или на сервере): npx tsx scripts/indexnow-submit-all.ts [https://avaterra-school.ru]
 */
import { pingIndexNow } from '../lib/indexnow';
import { fetchSitemapText, readSitemapUrls } from '../lib/seo/sitemap-read';

const base = (process.argv[2] || 'https://avaterra-school.ru').replace(/\/$/, '');

async function main() {
  // /sitemap.xml — индекс: адреса страниц лежат в дочерних картах разделов.
  const urls = await readSitemapUrls(`${base}/sitemap.xml`, fetchSitemapText);
  if (urls.length === 0) throw new Error('В sitemap не найдено URL');
  console.log(`Отправляем ${urls.length} URL из ${base}/sitemap.xml (с дочерними картами)…`);
  const out = await pingIndexNow(base, urls);
  console.log(out.ok ? `OK (HTTP ${out.status})` : `FAIL (HTTP ${out.status ?? 'network'})`);
  if (!out.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
