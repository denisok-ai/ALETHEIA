/**
 * Субтитры роликов: SRT → WebVTT (lib/content/subtitles.ts).
 */
import { describe, expect, it } from 'vitest';
import { CUE_MAX_CHARS, mergeCues, parseSrt, srtToVtt, tidyText } from '@/lib/content/subtitles';

const SRT = `1
00:00:00,000 --> 00:00:02,380
Нас никто этому не учил.

2
00:00:02,440 --> 00:00:03,520
Нас учат немножко

3
00:00:03,520 --> 00:00:04,980
другому, ну какое

4
00:00:04,980 --> 00:00:06,000
-то напряжение.

5
00:00:09,000 --> 00:00:10,000
После паузы.
`;

describe('субтитры роликов', () => {
  it('разбирает SRT с миллисекундами', () => {
    const cues = parseSrt(SRT);
    expect(cues).toHaveLength(5);
    expect(cues[1]).toEqual({ start: 2440, end: 3520, text: 'Нас учат немножко' });
  });

  it('склеивает обрывки, но не через конец предложения и длинную паузу', () => {
    const merged = mergeCues(parseSrt(SRT));
    expect(merged.map((c) => c.text)).toEqual([
      'Нас никто этому не учил.',
      'Нас учат немножко другому, ну какое-то напряжение.',
      'После паузы.',
    ]);
    expect(merged.every((c) => c.text.length <= CUE_MAX_CHARS)).toBe(true);
  });

  it('чинит дефис частиц у кириллицы (позитивный и негативный кейс)', () => {
    expect(tidyText('какое -то')).toBe('какое-то');
    expect(tidyText('кто - нибудь')).toBe('кто-нибудь');
    expect(tidyText('это - тот')).toBe('это - тот');
    expect(tidyText('слово ,запятая')).toBe('слово,запятая');
  });

  it('выдаёт валидный WebVTT с точкой в миллисекундах', () => {
    const vtt = srtToVtt(SRT);
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt).toContain('00:00:02.440 --> 00:00:06.000');
    expect(vtt).not.toMatch(/\d,\d{3}/);
  });
});
