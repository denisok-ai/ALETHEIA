import { describe, expect, it, vi } from 'vitest';
import { parseYooKassaSettings } from '@/lib/yookassa/config';
import { probeYooKassa } from '@/lib/yookassa/health';

const cfg = parseYooKassaSettings({ yookassa_shop_id: '1', yookassa_secret_key: 'x' }, () => 'secret')!;
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const probe = (fetchImpl: unknown) => probeYooKassa(cfg, { fetchImpl: fetchImpl as typeof fetch, retryDelayMs: 0 });

describe('проверка приёма оплаты через ЮKassa', () => {
  it('магазин включён — один запрос, без ошибки', async () => {
    const f = vi.fn(async () => reply({ account_id: '1', status: 'enabled' }));
    await expect(probe(f)).resolves.toBeUndefined();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('короткий сбой сети прощается со второй попытки', async () => {
    const f = vi
      .fn()
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockImplementation(async () => reply({ account_id: '1', status: 'enabled' }));
    await expect(probe(f)).resolves.toBeUndefined();
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('магазин отключён — ошибка', async () => {
    await expect(probe(vi.fn(async () => reply({ account_id: '1', status: 'disabled' })))).rejects.toThrow('disabled');
  });

  it('ключ отозван — ошибка', async () => {
    const f = vi.fn(async () => reply({ type: 'error', code: 'invalid_credentials', description: 'bad key' }, 401));
    await expect(probe(f)).rejects.toThrow();
  });
});
