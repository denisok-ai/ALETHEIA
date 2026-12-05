/**
 * Экран после заявки на сайте: переход в бота школы — главный шаг, а не «по желанию».
 *
 * Бот не может написать человеку первым ни в Telegram, ни в MAX: диалог открывает только
 * сам человек. Пока кнопка была второстепенной («хотите — продолжите в Telegram»), люди
 * оставляли телефон и уходили, а заявка ждала ручного звонка. Теперь: «Последний шаг —
 * откройте чат», крупные кнопки обоих мессенджеров; дальше клиента ведёт бот.
 * Ссылки приходят от API уже подписанными (привязка к заявке) — здесь только проверка домена.
 */
export function isTelegramBotUrl(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith('https://t.me/');
}

export function isMaxBotUrl(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith('https://max.ru/');
}

export function MessengerContinue({
  telegramUrl,
  maxUrl,
  compact = false,
}: {
  telegramUrl: string | null;
  maxUrl: string | null;
  /** Узкий виджет чата: кнопки в столбик, мельче отступы. */
  compact?: boolean;
}) {
  if (!telegramUrl && !maxUrl) return null;
  const btn =
    'inline-flex items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90';
  return (
    <div className={compact ? 'mt-2' : 'mt-4'}>
      <p className="font-semibold text-[var(--text)]">Последний шаг — откройте чат со школой</p>
      <p className={`mt-1 text-sm text-[var(--text-soft)] ${compact ? '' : 'mx-auto max-w-md'}`}>
        Бот подтвердит заявку, сразу ответит на вопросы и пришлёт материалы для старта. Выберите, где вам удобнее:
      </p>
      <div className={`mt-3 flex gap-2 ${compact ? 'flex-col' : 'flex-col justify-center sm:flex-row'}`}>
        {telegramUrl ? (
          <a href={telegramUrl} target="_blank" rel="noopener noreferrer" className={`${btn} bg-[#2AABEE]`}>
            Открыть в Telegram
          </a>
        ) : null}
        {maxUrl ? (
          <a href={maxUrl} target="_blank" rel="noopener noreferrer" className={`${btn} bg-[var(--plum)]`}>
            Открыть в MAX
          </a>
        ) : null}
      </div>
    </div>
  );
}
