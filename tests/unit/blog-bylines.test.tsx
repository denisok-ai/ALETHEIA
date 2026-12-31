import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { JsonLdBlogArticle } from '@/components/JsonLdBlogArticle';
import { EDITORIAL_BYLINE, isEditorialArticle } from '@/lib/content/blog-bylines';

function author(editorial: boolean) {
  const html = renderToStaticMarkup(
    <JsonLdBlogArticle
      headline="Заголовок"
      description="Описание"
      pageUrl="https://a.ru/blog/x"
      datePublished="2026-12-31"
      editorial={editorial}
    />
  );
  return JSON.parse(html.replace(/^<script[^>]*>|<\/script>$/g, '')).author;
}

describe('подпись статей блога', () => {
  it('справочная статья подписана редакцией, без имени Татьяны', () => {
    expect(isEditorialArticle('myshechnyy-test-v-psihologii')).toBe(true);
    const a = author(true);
    expect(a['@type']).toBe('Organization');
    expect(a.name).toBe(EDITORIAL_BYLINE);
    expect(JSON.stringify(a)).not.toMatch(/Стрельцов|#person/);
  });
  it('остальные статьи подписаны Татьяной', () => {
    expect(isEditorialArticle('kto-takoy-kineziolog')).toBe(false);
    expect(author(false)).toMatchObject({ '@type': 'Person', name: 'Татьяна Стрельцова' });
  });
});
