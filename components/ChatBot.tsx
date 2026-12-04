'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { ChatMarkdown } from '@/components/ChatMarkdown';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AVATERRA_OPEN_CHAT_EVENT } from '@/lib/chat-events';
import { botDeepLink } from '@/lib/social-links';
import { isMinimalPublicShell } from '@/lib/public-shell-paths';
import { trackGa4Lead } from '@/lib/analytics-events';

type Message = { role: 'user' | 'bot'; text: string };

export function ChatBot({ acqRef = null }: { acqRef?: string | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  // Разговор в чате раньше нигде не оседал: человек спрашивал и уходил без
  // следа. После второго ответа предлагаем способ продолжить — в боте (там
  // диалог начинает он сам, и лид заводится автоматически) или контактом.
  const [contact, setContact] = useState('');
  const [contactState, setContactState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [contactError, setContactError] = useState('');
  // Ссылка в бота с привязкой к заявке (l-<id>): так человек сам открывает диалог,
  // и дальше его ведёт воронка бота. Приходит из /api/chat/lead.
  const [leadTelegramUrl, setLeadTelegramUrl] = useState<string | null>(null);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const botAnswers = messages.filter((m) => m.role === 'bot').length;
  const showHandoff = botAnswers >= 2 && !handoffDismissed && contactState !== 'sent';
  const lastQuestion = [...messages].reverse().find((m) => m.role === 'user')?.text ?? '';

  const sendContact = async () => {
    const value = contact.trim();
    if (!value || contactState === 'sending') return;
    setContactState('sending');
    setContactError('');
    try {
      const res = await fetch('/api/chat/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact: value, question: lastQuestion }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setContactState('error');
        setContactError(data?.error || 'Не удалось отправить. Попробуйте позже.');
        return;
      }
      trackGa4Lead('chat');
      if (typeof data?.telegramUrl === 'string' && data.telegramUrl.startsWith('https://t.me/')) {
        setLeadTelegramUrl(data.telegramUrl);
      }
      setContactState('sent');
      setContact('');
    } catch {
      setContactState('error');
      setContactError('Ошибка соединения. Попробуйте позже.');
    }
  };

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(AVATERRA_OPEN_CHAT_EVENT, onOpen);
    return () => window.removeEventListener(AVATERRA_OPEN_CHAT_EVENT, onOpen);
  }, []);

  const send = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text }]);
    setLoading(true);
    try {
      // История диалога: без неё бот забывал контекст и на «а рассрочка есть?»
      // отвечал невпопад. Шлём последние реплики, сервер их фильтрует и ограничивает.
      const history = messages.slice(-8).map((m) => ({
        role: m.role === 'bot' ? 'assistant' : 'user',
        content: m.text,
      }));
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [...prev, { role: 'bot', text: data?.error || 'Ошибка. Попробуйте позже.' }]);
        return;
      }
      setMessages((prev) => [...prev, { role: 'bot', text: data.answer || 'Нет ответа.' }]);
    } catch {
      setMessages((prev) => [...prev, { role: 'bot', text: 'Ошибка соединения. Попробуйте позже.' }]);
    } finally {
      setLoading(false);
    }
  };

  if (pathname?.startsWith('/portal/admin') || isMinimalPublicShell(pathname)) {
    return null;
  }

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="fixed bottom-20 right-4 z-[110] w-[calc(100vw-2rem)] max-w-md rounded-t-[1.75rem] rounded-b-xl border border-[#E2E8F0] bg-white/95 shadow-[var(--shadow-card)] backdrop-blur-md md:bottom-24 md:right-6"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4 rounded-t-[1.75rem] bg-white">
              <span className="font-bold text-[var(--portal-text)] text-base">Консультант курса «Тело знает всё»</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full p-2 text-[var(--portal-text-muted)] hover:bg-black/5 hover:text-[var(--portal-text)] transition-colors"
                aria-label="Закрыть чат"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div ref={listRef} className="h-80 overflow-y-auto p-5 space-y-4 bg-white">
              {messages.length === 0 && (
                <div className="text-sm text-[var(--portal-text)] space-y-2">
                  <p>
                    Задайте любой вопрос о курсе, здоровье, усталости, страхах, деньгах или отношениях. Я отвечу по базе
                    знаний курса.
                  </p>
                  <p className="text-xs text-[var(--portal-text-muted)]">
                    Не указывайте в сообщениях персональные данные третьих лиц, паспортные данные, адрес и сведения о
                    состоянии здоровья. Текст запроса обрабатывается для ответа (в т.ч. может передаваться поставщику
                    ИИ). Подробнее — в{' '}
                    <Link href="/privacy" className="text-accent underline hover:opacity-90">
                      Политике обработки персональных данных
                    </Link>
                    .
                  </p>
                </div>
              )}
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={cn(
                    'rounded-xl px-4 py-3 text-sm max-w-[90%]',
                    m.role === 'user'
                      ? 'ml-auto bg-[var(--lavender-soft)] text-[var(--portal-text)]'
                      : 'mr-auto bg-[var(--lavender-light)] text-[var(--portal-text)]'
                  )}
                >
                  {m.role === 'user' ? (
                    <p className="whitespace-pre-wrap">{m.text}</p>
                  ) : (
                    <div className="chat-markdown [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_strong]:font-semibold [&_ul]:my-2 [&_ol]:my-2 [&_li]:my-0.5 [&_a]:text-accent [&_a]:underline [&_a:hover]:opacity-80">
                      <ChatMarkdown>{m.text}</ChatMarkdown>
                    </div>
                  )}
                </div>
              ))}
              {loading && (
                <div className="mr-auto rounded-xl px-3 py-2 text-sm bg-[var(--lavender-light)] text-[var(--portal-text-muted)]">
                  Думаю…
                </div>
              )}
              {contactState === 'sent' && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[var(--lavender-light)] px-4 py-3 text-sm text-[var(--portal-text)]">
                  <p>Спасибо! Специалист школы ответит в течение рабочего дня.</p>
                  {leadTelegramUrl && (
                    <>
                      <p className="mt-2">Быстрее — в Telegram: ответим сразу и поможем выбрать программу.</p>
                      <a
                        href={leadTelegramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-block rounded-lg bg-[var(--plum)] px-3 py-2 font-semibold text-white"
                      >
                        Продолжить в Telegram
                      </a>
                    </>
                  )}
                </div>
              )}
              {showHandoff && (
                <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-[var(--portal-text)]">Продолжить с живым специалистом?</p>
                    <button
                      type="button"
                      onClick={() => setHandoffDismissed(true)}
                      className="shrink-0 rounded-full px-2 text-[var(--portal-text-muted)] hover:bg-black/5"
                      aria-label="Скрыть предложение"
                    >
                      ×
                    </button>
                  </div>
                  <a
                    href={botDeepLink('chat', { ref: acqRef })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 flex w-full items-center justify-center rounded-xl bg-plum px-4 py-2.5 font-semibold text-white transition-colors hover:bg-plum/90"
                  >
                    Открыть бот в Telegram
                  </a>
                  <p className="mt-3 text-xs text-[var(--portal-text-muted)]">
                    Или оставьте контакт — специалист напишет сам:
                  </p>
                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && sendContact()}
                      placeholder="Телефон или e-mail"
                      className="flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm placeholder:text-[var(--portal-text-soft)] focus:border-[var(--portal-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--portal-accent)]/50"
                      disabled={contactState === 'sending'}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="default"
                      onClick={sendContact}
                      disabled={contactState === 'sending' || !contact.trim()}
                      className="shrink-0 rounded-xl"
                    >
                      {contactState === 'sending' ? '…' : 'Отправить'}
                    </Button>
                  </div>
                  {contactError && <p className="mt-2 text-xs text-red-600">{contactError}</p>}
                  <p className="mt-2 text-xs text-[var(--portal-text-muted)]">
                    Отправляя контакт, вы соглашаетесь с{' '}
                    <Link href="/privacy" className="text-accent underline hover:opacity-90">
                      политикой обработки персональных данных
                    </Link>
                    .
                  </p>
                </div>
              )}
            </div>
            <div className="border-t border-[#E2E8F0] p-4 rounded-b-xl bg-white">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && send()}
                  placeholder="Напишите вопрос..."
                  className="flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm placeholder:text-[var(--portal-text-soft)] focus:outline-none focus:ring-2 focus:ring-[var(--portal-accent)]/50 focus:border-[var(--portal-accent)]"
                  disabled={loading}
                />
                <Button
                  type="button"
                  variant="primary"
                  size="default"
                  onClick={send}
                  disabled={loading || !input.trim()}
                  className="shrink-0 rounded-xl"
                >
                  Отправить
                </Button>
              </div>
              <p className="mt-2 text-xs text-[var(--portal-text-muted)]">
                Ответы по базе знаний курса. Не заменяют консультацию врача.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="fixed bottom-6 right-4 z-[105] flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg hover:scale-105 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent/60 md:bottom-8 md:right-6 bg-[#b8a078] hover:bg-[#a08c64] focus:ring-accent"
        aria-label={open ? 'Закрыть чат' : 'Открыть чат с консультантом'}
      >
        {open ? (
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
        )}
      </motion.button>
    </>
  );
}
