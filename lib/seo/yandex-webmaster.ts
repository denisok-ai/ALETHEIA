/**
 * Яндекс.Вебмастер API: переобход URL и метрики индексации.
 *
 * Токен лежит НЕ в .env приложения, а в /opt/ALETHEIA/secrets/seo.env
 * (каталог 700, файл 600) — чтобы SEO-доступ не разъезжался по бэкапам
 * и деплой-веткам вместе с обычным окружением. Читается через lib/seo/secrets.ts.
 *
 * Зачем: аудит 30.08.2026 показал ИКС=0 и ~9 показов при нормальной
 * индексации (52/59 в поиске). Переобход новых статей и еженедельный
 * контроль динамики — та часть рычага, которую можно автоматизировать.
 */
import { getSeoSecret } from './secrets';

const API = 'https://api.webmaster.yandex.net/v4';
export const HOST_ID = 'https:avaterra-school.ru:443';

let cachedToken: string | null | undefined;
let cachedUserId: number | undefined;

/**
 * Токен Вебмастера: YANDEX_WEBMASTER_TOKEN, запасной YANDEX_OAUTH_TOKEN (env → secrets-файл).
 * null — не настроен. Результат (в том числе null) кешируется до перезапуска процесса.
 */
export function getWebmasterToken(): string | null {
  if (cachedToken !== undefined) return cachedToken;
  const token = getSeoSecret('YANDEX_WEBMASTER_TOKEN') ?? getSeoSecret('YANDEX_OAUTH_TOKEN') ?? '';
  cachedToken = token || null;
  return cachedToken;
}

/** GET/POST к API Вебмастера с токеном. null — нет токена, сбой сети или не-2xx (см. webmaster-metrics). */
export async function api<T>(path: string, init?: RequestInit): Promise<T | null> {
  const token = getWebmasterToken();
  if (!token) return null;
  try {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        Authorization: `OAuth ${token}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      // 429 на переобходе = квота исчерпана — это ожидаемый исход, не ошибка кода.
      if (res.status !== 429) {
        console.warn(`[yandex-webmaster] ${path}: HTTP ${res.status}`);
      }
      return null;
    }
    return (await res.json()) as T;
  } catch (e) {
    // undici прячет причину сетевого сбоя в cause (ConnectTimeoutError, ENOTFOUND…) — пишем её код.
    const cause = e instanceof Error ? (e.cause as { code?: string } | undefined)?.code : undefined;
    console.warn(
      '[yandex-webmaster] запрос не удался:',
      path,
      e instanceof Error ? e.message : e,
      cause ? `(${cause})` : ''
    );
    return null;
  }
}

/** ID пользователя Вебмастера (кешируется после первого успешного ответа). */
export async function userId(): Promise<number | null> {
  if (cachedUserId !== undefined) return cachedUserId;
  const u = await api<{ user_id: number }>('/user');
  if (!u) return null;
  cachedUserId = u.user_id;
  return cachedUserId;
}

/** Префикс пути ресурса сайта: /user/{uid}/hosts/{HOST_ID}. */
export function hostBase(uid: number): string {
  return `/user/${uid}/hosts/${HOST_ID}`;
}

/** Отправить URL на переобход. true — принят (false — квота/ошибка/нет токена). */
export async function recrawlUrl(url: string): Promise<boolean> {
  const uid = await userId();
  if (!uid) return false;
  const r = await api<{ task_id?: string }>(`${hostBase(uid)}/recrawl/queue`, {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
  return Boolean(r?.task_id);
}

export type WebmasterDigest = {
  sqi: number;
  searchablePages: number;
  problems: string[]; // коды проблем в состоянии PRESENT
  quotaRemainder: number;
  topQueries: Array<{ query: string; shows: number; clicks: number }>;
};

/** Сводка для еженедельного дайджеста. null — токен не настроен или API недоступен. */
export async function fetchWebmasterDigest(): Promise<WebmasterDigest | null> {
  const uid = await userId();
  if (!uid) return null;
  const base = hostBase(uid);

  const [summary, quota, queries, diag] = await Promise.all([
    api<{ sqi: number; searchable_pages_count: number }>(`${base}/summary`),
    api<{ quota_remainder: number }>(`${base}/recrawl/quota`),
    api<{ queries: Array<{ query_text: string; indicators?: Record<string, number> }> }>(
      `${base}/search-queries/popular?order_by=TOTAL_SHOWS&query_indicator=TOTAL_SHOWS&query_indicator=TOTAL_CLICKS`
    ),
    api<{ problems: Record<string, { severity: string; state: string }> }>(`${base}/diagnostics`),
  ]);
  if (!summary) return null;

  const problems = Object.entries(diag?.problems ?? {})
    .filter(([, p]) => p.state === 'PRESENT')
    .map(([code]) => code);

  // До 30 запросов: топ-8 показываем, остальные нужны для «тем без кликов» и «новых».
  const topQueries = (queries?.queries ?? []).slice(0, 30).map((q) => ({
    query: q.query_text,
    shows: Math.round(q.indicators?.TOTAL_SHOWS ?? 0),
    clicks: Math.round(q.indicators?.TOTAL_CLICKS ?? 0),
  }));

  return {
    sqi: summary.sqi,
    searchablePages: summary.searchable_pages_count,
    problems,
    quotaRemainder: quota?.quota_remainder ?? 0,
    topQueries,
  };
}
