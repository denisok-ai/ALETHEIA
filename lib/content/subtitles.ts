/**
 * Субтитры к роликам: SRT (расшифровка из конвейера роликов) → WebVTT для <track kind="captions">.
 *
 * Расшифровщик режет речь на обрывки по 1–2 секунды («ну то», «есть система должна уметь»):
 * читать такие субтитры тяжело. Склеиваем соседние реплики, пока фраза короче лимита,
 * паузы между ними короткие и предложение не закончилось.
 */

export type Cue = { start: number; end: number; text: string };

/** Максимум символов в одной реплике (две строки по ~42 — норма для мобильного 9:16). */
export const CUE_MAX_CHARS = 84;
/** Максимальная длительность реплики, мс. */
export const CUE_MAX_MS = 6000;
/** Паузу длиннее этой не склеиваем: это смена мысли. */
const MERGE_GAP_MS = 400;

function parseTime(t: string): number {
  const m = /^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(t.trim());
  if (!m) throw new Error(`Неверное время в SRT: ${t}`);
  return ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]);
}

function formatTime(ms: number): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
}

/** Чистка артефактов расшифровки: «какое -то» → «какое-то», двойные пробелы. */
export function tidyText(text: string): string {
  return (
    text
      // \b в JS не видит кириллицу — граница слова через \p{L} с флагом u.
      .replace(/(\p{L})\s*-\s+(то|либо|нибудь|таки)(?!\p{L})/gu, '$1-$2')
      .replace(/(\p{L})\s+-(то|либо|нибудь|таки)(?!\p{L})/gu, '$1-$2')
      .replace(/\s+([,.!?;:])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim()
  );
}

export function parseSrt(srt: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of srt.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx < 0) continue;
    const [a, b] = lines[timeIdx].split('-->');
    const text = tidyText(lines.slice(timeIdx + 1).join(' '));
    if (!text) continue;
    cues.push({ start: parseTime(a), end: parseTime(b), text });
  }
  return cues;
}

export function mergeCues(cues: readonly Cue[]): Cue[] {
  const out: Cue[] = [];
  for (const c of cues) {
    const prev = out[out.length - 1];
    const canMerge =
      prev &&
      !/[.!?…]$/.test(prev.text) &&
      c.start - prev.end <= MERGE_GAP_MS &&
      c.end - prev.start <= CUE_MAX_MS &&
      prev.text.length + 1 + c.text.length <= CUE_MAX_CHARS;
    if (canMerge) {
      prev.end = c.end;
      prev.text = tidyText(`${prev.text} ${c.text}`);
    } else {
      out.push({ ...c });
    }
  }
  return out;
}

/** Длинную реплику — в две строки по ближайшему к середине пробелу. */
function wrap(text: string): string {
  if (text.length <= 42) return text;
  const mid = text.length / 2;
  let best = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  return best < 0 ? text : `${text.slice(0, best)}\n${text.slice(best + 1)}`;
}

export function toVtt(cues: readonly Cue[]): string {
  const body = cues.map((c) => `${formatTime(c.start)} --> ${formatTime(c.end)}\n${wrap(c.text)}`).join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export function srtToVtt(srt: string): string {
  return toVtt(mergeCues(parseSrt(srt)));
}
