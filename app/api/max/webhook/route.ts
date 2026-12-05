/**
 * Вебхук бота школы в MAX (lib/max-bot/handler.ts).
 *
 * MAX шлёт POST с событием и секретом в заголовке x-max-bot-api-secret (задаётся при
 * подписке, scripts/max-bot-setup.ts). Отвечаем 200 сразу, обработку (AI-ответ может
 * идти несколько секунд) переносим в after(): иначе MAX сочтёт доставку неудачной и повторит.
 * Без секрета или с чужим секретом — 401, событие не обрабатывается.
 */
import { after, NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { timingSafeStringEqual } from '@/lib/timing-safe';
import { handleMaxUpdate, type MaxUpdate } from '@/lib/max-bot/handler';
import { MAX_WEBHOOK_SECRET_KEY } from '@/lib/max-bot/links';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function expectedSecret(): Promise<string> {
  const fromEnv = process.env.MAX_WEBHOOK_SECRET?.trim();
  if (fromEnv) return fromEnv;
  const row = await prisma.systemSetting.findUnique({ where: { key: MAX_WEBHOOK_SECRET_KEY } });
  return row?.value?.trim() ?? '';
}

export async function POST(request: NextRequest) {
  const secret = await expectedSecret();
  const got = request.headers.get('x-max-bot-api-secret') ?? '';
  if (!secret || !timingSafeStringEqual(got, secret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const update = (await request.json().catch(() => null)) as MaxUpdate | null;
  if (!update || typeof update.update_type !== 'string') {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  after(async () => {
    try {
      await handleMaxUpdate(update);
    } catch (e) {
      console.error('[max-bot] обработка события:', update.update_type, e);
    }
  });
  return NextResponse.json({ ok: true });
}
