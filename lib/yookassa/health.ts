/**
 * Проверка приёма оплаты через ЮKassa: GET /me одним запросом подтверждает доступность API,
 * действующий ключ и активный магазин. Платёж не создаётся.
 */
import { fetchYooKassaAccount } from '@/lib/yookassa/client';
import type { YooKassaConfig } from '@/lib/yookassa/config';

const RETRY_DELAY_MS = 3_000;

type ProbeOptions = { fetchImpl?: typeof fetch; retryDelayMs?: number };

async function probeOnce(cfg: YooKassaConfig, fetchImpl?: typeof fetch): Promise<void> {
  const account = await fetchYooKassaAccount(cfg, fetchImpl);
  if (account.status && account.status !== 'enabled') {
    throw new Error(`магазин ЮKassa в статусе «${account.status}» — платежи не принимаются`);
  }
}

/** Бросает исключение, если оплатить нельзя. Один повтор — чтобы короткий сбой сети не будил владельца. */
export async function probeYooKassa(cfg: YooKassaConfig, opts: ProbeOptions = {}): Promise<void> {
  try {
    await probeOnce(cfg, opts.fetchImpl);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, opts.retryDelayMs ?? RETRY_DELAY_MS));
    await probeOnce(cfg, opts.fetchImpl);
  }
}
