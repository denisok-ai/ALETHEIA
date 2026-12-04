/**
 * Привязка учётки портала к deep link бота: часть `u-<userId>-<sig>`.
 * Подделка и чужой userId отвергаются; без NEXTAUTH_SECRET учётка не подписывается и не принимается.
 * Старые payload (без u-части) разбираются как раньше.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { buildStartPayload, parseStartPayload, START_PAYLOAD_MAX_LEN } from '@/lib/telegram-bot/deep-link';
import { signUserLink, userLinkCodec, verifyUserLink } from '@/lib/telegram-bot/user-link-sign';

const USER = 'clx0abc123def456ghi789jkl'; // формат cuid: 25 символов, без `_` и `-`
const OTHER = 'clx9zzz999yyy888xxx777www';

const savedSecret = process.env.NEXTAUTH_SECRET;
afterEach(() => {
  if (savedSecret === undefined) delete process.env.NEXTAUTH_SECRET;
  else process.env.NEXTAUTH_SECRET = savedSecret;
});

describe('подпись учётки', () => {
  it('подпись — 10 hex-символов и проходит проверку', () => {
    const sig = signUserLink(USER);
    expect(sig).toMatch(/^[0-9a-f]{10}$/);
    expect(verifyUserLink(USER, sig!)).toBe(true);
  });

  it('подпись детерминирована для того же секрета', () => {
    expect(signUserLink(USER)).toBe(signUserLink(USER));
    expect(signUserLink(USER)).not.toBe(signUserLink(OTHER));
  });

  it('подделанная подпись и подпись чужого userId отвергаются', () => {
    expect(verifyUserLink(USER, '0000000000')).toBe(false);
    expect(verifyUserLink(USER, signUserLink(OTHER)!)).toBe(false);
    expect(verifyUserLink(USER, 'abc')).toBe(false);
  });

  it('без NEXTAUTH_SECRET не подписываем и не принимаем', () => {
    const sig = signUserLink(USER)!;
    delete process.env.NEXTAUTH_SECRET;
    expect(signUserLink(USER)).toBeNull();
    expect(verifyUserLink(USER, sig)).toBe(false);
    process.env.NEXTAUTH_SECRET = '   ';
    expect(signUserLink(USER)).toBeNull();
  });
});

describe('payload с учёткой', () => {
  it('source + userId + ref укладываются в 64 символа и разбираются обратно', () => {
    const payload = buildStartPayload({ source: 'portal-student', userId: USER, ref: 'tg-01' }, userLinkCodec);
    expect(payload.length).toBeLessThanOrEqual(START_PAYLOAD_MAX_LEN);
    expect(payload).toContain(`u-${USER}-`);
    expect(parseStartPayload(payload, userLinkCodec)).toEqual({
      entrySource: 'portal-student',
      userId: USER,
      ref: 'tg-01',
    });
  });

  it('при превышении 64 символов сначала отбрасывается ref, userId и leadId сохраняются', () => {
    const payload = buildStartPayload(
      { source: 'a'.repeat(32), leadId: 42, userId: USER, ref: 'tg-01' },
      userLinkCodec
    );
    expect(payload.length).toBeLessThanOrEqual(START_PAYLOAD_MAX_LEN);
    expect(payload).not.toContain('rtg01');
    const parsed = parseStartPayload(payload, userLinkCodec);
    expect(parsed.userId).toBe(USER);
    expect(parsed.leadId).toBe(42);
    expect(parsed.ref).toBeUndefined();
  });

  it('подделанная u-часть молча игнорируется, остальные части работают', () => {
    const lead = buildStartPayload({ leadId: 7 }, userLinkCodec);
    const parsed = parseStartPayload(`s-blog_u-${USER}-0000000000_${lead}`, userLinkCodec);
    expect(parsed).toEqual({ entrySource: 'blog', leadId: 7 });
  });

  it('без кодека (клиентский путь) u-часть не принимается', () => {
    const payload = buildStartPayload({ source: 'portal-student', userId: USER }, userLinkCodec);
    expect(parseStartPayload(payload)).toEqual({ entrySource: 'portal-student' });
  });

  it('без NEXTAUTH_SECRET userId не добавляется в ссылку', () => {
    delete process.env.NEXTAUTH_SECRET;
    expect(buildStartPayload({ source: 'portal-student', userId: USER }, userLinkCodec)).toBe('s-portal-student');
  });

  it('старые payload без u-части разбираются как раньше', () => {
    expect(parseStartPayload('s-blog', userLinkCodec)).toEqual({ entrySource: 'blog' });
    expect(parseStartPayload('s-site-footer_rtg01', userLinkCodec)).toEqual({
      entrySource: 'site-footer',
      ref: 'tg-01',
    });
    // Неподписанная заявка (старый формат) больше не принимается.
    expect(parseStartPayload('l-7', userLinkCodec)).toEqual({});
  });
});
