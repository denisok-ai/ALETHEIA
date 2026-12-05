/**
 * Клиент Bot API MAX для диалогов с клиентами (бот-собеседник, lib/max-bot).
 *
 * Сверено с официальной библиотекой @maxhub/max-bot-api 1.1.0 (05.12.2026; dev.max.ru —
 * SPA, текст по HTTP не отдаёт):
 *  - POST /messages?chat_id=|user_id=  body { text, format, attachments }
 *    клавиатура — attachment { type: 'inline_keyboard', payload: { buttons: Button[][] } };
 *  - POST /answers?callback_id=        body { notification?, message? } — ответ на нажатие;
 *  - POST /subscriptions               body { url, secret, update_types } — вебхук;
 *    MAX присылает секрет в заголовке x-max-bot-api-secret;
 * Авторизация — заголовок Authorization: <токен> (как в коннекторе канала).
 * Токен — тот же max_bot_token, что у публикатора канала: один бот и публикует, и разговаривает.
 */
import { maxFetch } from '@/lib/social/connectors/max-http';
import { MAX_API_BASE, resolveMaxToken } from '@/lib/social/connectors/max';

export type MaxButton =
  | { type: 'callback'; text: string; payload: string }
  | { type: 'link'; text: string; url: string }
  | { type: 'request_contact'; text: string };

export type MaxSendResult = { ok: true; mid: string | null } | { ok: false; error: string };

const TIMEOUT_MS = 10_000;

async function call(method: 'GET' | 'POST', pathAndQuery: string, body?: unknown): Promise<Record<string, unknown>> {
  const token = await resolveMaxToken();
  if (!token) throw new Error('Не задан токен бота MAX (max_bot_token)');
  const res = await maxFetch(`${MAX_API_BASE}${pathAndQuery}`, {
    method,
    headers: {
      Authorization: token,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // Токен в текст ошибки не попадает: только код и сообщение API.
    throw new Error(
      `MAX ${pathAndQuery.split('?')[0]}: ${[data.code, data.message].filter(Boolean).join(': ') || `HTTP ${res.status}`}`
    );
  }
  return data;
}

/** Тело сообщения: текст в HTML-подмножестве MAX (b, i, a, code) и кнопки под ним. */
export function buildMessageBody(text: string, buttons?: MaxButton[][]): Record<string, unknown> {
  const body: Record<string, unknown> = { text: text.slice(0, 4000), format: 'html' };
  if (buttons && buttons.length > 0) {
    body.attachments = [{ type: 'inline_keyboard', payload: { buttons } }];
  }
  return body;
}

export async function maxSendMessage(
  to: { chatId: bigint | number } | { userId: bigint | number },
  text: string,
  buttons?: MaxButton[][]
): Promise<MaxSendResult> {
  const q = 'chatId' in to ? `chat_id=${to.chatId}` : `user_id=${to.userId}`;
  try {
    const data = await call('POST', `/messages?${q}&disable_link_preview=true`, buildMessageBody(text, buttons));
    const mid = ((data.message as { body?: { mid?: string } } | undefined)?.body?.mid ?? null) as string | null;
    return { ok: true, mid };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Ответ на нажатие кнопки: без него у человека крутится индикатор. */
export async function maxAnswerCallback(callbackId: string, notification?: string): Promise<void> {
  try {
    await call('POST', `/answers?callback_id=${encodeURIComponent(callbackId)}`, notification ? { notification } : {});
  } catch (e) {
    console.error('[max-bot] answer callback:', e);
  }
}

export const MAX_BOT_UPDATE_TYPES = ['bot_started', 'message_created', 'message_callback', 'bot_stopped'] as const;

export async function maxSubscribeWebhook(url: string, secret: string): Promise<void> {
  await call('POST', '/subscriptions', { url, secret, update_types: MAX_BOT_UPDATE_TYPES });
}
