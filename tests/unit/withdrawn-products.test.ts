/**
 * Курсы, снятые с продажи 01.12.2026 (решение владельца, временно): «Пробуждение» (2 тарифа)
 * и «Мастер VIP». Бот их не предлагает, навигация и блок цен их не показывают.
 * Вернуть продукт — убрать slug из WITHDRAWN_SLUGS и редиректы в next.config.mjs.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/db', () => ({ prisma: {} }));

import { WITHDRAWN_SLUGS } from '@/lib/telegram-bot/offer';

const WITHDRAWN = ['probuzhdenie-group', 'probuzhdenie-individual', 'avaterra-master-vip'];

function source(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf-8');
}

describe('снятые с продажи продукты', () => {
  it('бот не предлагает три снятых тарифа', () => {
    for (const slug of WITHDRAWN) expect(WITHDRAWN_SLUGS.has(slug)).toBe(true);
  });

  it('шапка и блок цен не содержат «Пробуждение» и «VIP»', () => {
    for (const rel of ['components/sections/Header.tsx', 'components/sections/Pricing.tsx']) {
      const text = source(rel);
      expect(text, rel).not.toMatch(/probuzhdenie|master-vip|Пробуждени|Мастер VIP/);
    }
  });
});
