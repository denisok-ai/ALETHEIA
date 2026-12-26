import { describe, expect, it } from 'vitest';
import { telegramAdBlock, telegramAdSigns } from '@/lib/social/telegram-ad-guard';

const BEFORE = new Date('2026-12-31T20:59:59Z');
const FROM = new Date('2026-12-31T21:00:00Z');

describe('запрет продающих постов в Telegram с 01.01.2027', () => {
  it.each([
    ['Практикум за 5 000 ₽', 'цена'],
    ['Стоит 500 руб. в месяц', 'цена'],
    ['Успейте купить практикум', 'призыв купить'],
    ['Действует скидка для подписчиков', 'призыв купить'],
    ['Запишитесь на разбор', 'призыв записаться'],
    [
      '<a href="https://avaterra-school.ru/course/navyki?ref=tg-01">Подробнее</a>',
      'ссылка на страницу курса или тарифа',
    ],
  ])('%s — продажа', (text, reason) => {
    expect(telegramAdSigns(text)).toContain(reason);
    expect(telegramAdBlock(text, FROM)).toContain(reason);
  });

  it('анонс статьи и обычные слова проходят', () => {
    const text = 'Почему 10 рубашек висят в шкафу\n\nЧитать на сайте: https://avaterra-school.ru/blog/karta-emotsiy';
    expect(telegramAdSigns(text)).toEqual([]);
    expect(telegramAdBlock(text, FROM)).toBeNull();
  });

  it('до полуночи 1 января по Москве ничего не задерживает', () => {
    expect(telegramAdBlock('Купить за 5 000 ₽', BEFORE)).toBeNull();
  });
});
