/**
 * Кем подписана статья блога. По умолчанию автор — Татьяна Стрельцова.
 *
 * Справочные статьи, которые Татьяна не писала и не вычитывала, подписывает редакция школы:
 * чужой текст под её именем вводил бы читателя в заблуждение. Когда Татьяна прочитает статью
 * и согласится поставить имя, slug убирается из списка.
 */
export const EDITORIAL_BYLINE = 'Редакция школы Аватэрра';

const EDITORIAL_SLUGS: ReadonlySet<string> = new Set(['myshechnyy-test-v-psihologii']);

export function isEditorialArticle(slug: string): boolean {
  return EDITORIAL_SLUGS.has(slug);
}
