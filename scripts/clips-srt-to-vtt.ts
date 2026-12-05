/**
 * Субтитры к роликам: AVATERRA/private/clips/<slug>.srt → <slug>.vtt (рядом, в private).
 * VTT в git не кладём: расшифровки из платного курса (репозиторий публичный).
 * Заливка на сервер — scripts/clips-upload.sh (поле captions в lib/content/videos.ts).
 *
 * Запуск: npx tsx scripts/clips-srt-to-vtt.ts [каталог]   (по умолчанию ~/projects/AVATERRA/private/clips)
 * Перед заливкой прочитайте VTT глазами: расшифровка автоматическая.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { VIDEO_CLIPS } from '../lib/content/videos';
import { srtToVtt } from '../lib/content/subtitles';

const dir = process.argv[2] ?? path.join(homedir(), 'projects/AVATERRA/private/clips');
let failed = 0;
for (const clip of VIDEO_CLIPS) {
  if (!clip.captions) continue;
  const srt = path.join(dir, clip.captions.replace(/\.vtt$/, '.srt'));
  if (!existsSync(srt)) {
    console.error(`НЕТ SRT: ${srt}`);
    failed += 1;
    continue;
  }
  const out = path.join(dir, clip.captions);
  const vtt = srtToVtt(readFileSync(srt, 'utf8'));
  writeFileSync(out, vtt);
  console.log(`${clip.slug}: ${vtt.split('-->').length - 1} реплик → ${out}`);
}
process.exit(failed ? 1 : 0);
