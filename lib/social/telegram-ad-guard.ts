/**
 * Запрет продающих постов в Telegram с 01.01.2027 (решение владельца 26.12.2026).
 *
 * С этой даты реклама в Telegram и YouTube не допускается (разъяснение ФАС от 14.12.2026), исключения для
 * собственного канала мы не нашли. До ответа юриста канал получает только полезные материалы и анонсы статей.
 * Проверка намеренно строгая: ссылка на страницу курса или тарифа тоже считается продажей.
 */

/** 01.01.2027 00:00 по Москве. */
export const TELEGRAM_AD_BAN_FROM = new Date('2026-12-31T21:00:00Z');

const SIGNS: readonly { re: RegExp; reason: string }[] = [
  { re: /\d[\d\s.,]*(?:₽|руб(?:\.|л|(?!\p{L})))/iu, reason: 'цена' },
  {
    re: /(?<!\p{L})(?:купи(?:ть|те)?|оплати(?:ть|те)?|закажи(?:те)?|заказать|скидк\p{L}*|рассрочк\p{L}*|акци[яюи])(?!\p{L})/iu,
    reason: 'призыв купить',
  },
  { re: /(?<!\p{L})(?:запишитесь|записаться|успейте)(?!\p{L})/iu, reason: 'призыв записаться' },
  { re: /\/(?:course|services|pay)\//i, reason: 'ссылка на страницу курса или тарифа' },
];

/** Признаки продажи в тексте поста; пустой список — пост можно публиковать. */
export function telegramAdSigns(text: string): string[] {
  return SIGNS.filter(({ re }) => re.test(text)).map(({ reason }) => reason);
}

/** Причина задержать пост в Telegram или null. До даты запрета ничего не задерживает. */
export function telegramAdBlock(text: string, at: Date): string | null {
  if (at < TELEGRAM_AD_BAN_FROM) return null;
  const signs = telegramAdSigns(text);
  return signs.length > 0 ? `реклама в Telegram запрещена с 01.01.2027 (${signs.join(', ')})` : null;
}
