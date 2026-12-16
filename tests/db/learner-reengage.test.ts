/**
 * Второй этап напоминаний (lib/learner-reengage.ts): «открыл курс и застрял».
 * Без включённой настройки ничего не шлётся; окно простоя 14–180 дней; лимиты повторов.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { buildReengageEmail, reengageStalledLearners, REENGAGE_ENABLED_KEY } from '@/lib/learner-reengage';
import { maskContacts } from '@/lib/site-chat-questions';

const DAY = 24 * 3600 * 1000;
const NOW = Date.now();
let courseId = '';

async function student(email: string, idleDays: number | null, opts: { staff?: boolean } = {}) {
  const u = await prisma.user.create({ data: { email, passwordHash: 'x', displayName: 'Анна' } });
  if (opts.staff) await prisma.profile.create({ data: { id: `p-${u.id}`, userId: u.id, role: 'admin' } });
  const e = await prisma.enrollment.create({
    data: { userId: u.id, courseId, enrolledAt: new Date(NOW - 200 * DAY) },
  });
  if (idleDays !== null) {
    await prisma.scormProgress.create({
      data: { userId: u.id, courseId, lessonId: 'l1', lastUpdated: new Date(NOW - idleDays * DAY) },
    });
  }
  return e;
}

async function cleanup() {
  await prisma.emailDeliveryLog.deleteMany({ where: { module: 'reengage' } });
  await prisma.scormProgress.deleteMany({ where: { courseId } });
  await prisma.enrollment.deleteMany({ where: { courseId } });
  await prisma.profile.deleteMany({ where: { user: { email: { endsWith: '@reengage.test' } } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: '@reengage.test' } } });
  await prisma.systemSetting.deleteMany({ where: { key: REENGAGE_ENABLED_KEY } });
}

beforeAll(async () => {
  courseId = (await prisma.course.create({ data: { title: 'Курс застрявших (тест)', status: 'published' } })).id;
});
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.course.deleteMany({ where: { id: courseId } });
  await prisma.$disconnect();
});

describe('reengageStalledLearners', () => {
  it('выключено владельцем — только would-send, писем нет', async () => {
    await student('a@reengage.test', 30);
    const r = await reengageStalledLearners({ dryRun: false, now: NOW });
    expect(r.enabled).toBe(false);
    expect(r.dryRun).toBe(true);
    expect(r.outcomes.map((o) => o.action)).toEqual(['would-send']);
    expect(await prisma.emailDeliveryLog.count({ where: { module: 'reengage' } })).toBe(0);
  });

  it('окно 14–180 дней: свежий, давний, не открывавший и админ — вне выборки', async () => {
    await student('fresh@reengage.test', 5);
    await student('cold@reengage.test', 400);
    await student('never@reengage.test', null);
    await student('staff@reengage.test', 30, { staff: true });
    const due = await student('due@reengage.test', 40);
    const r = await reengageStalledLearners({ dryRun: true, now: NOW });
    expect(r.outcomes.map((o) => o.enrollmentId)).toEqual([due.id]);
    expect(r.outcomes[0].idleDays).toBe(40);
  });

  it('включено: попытка пишется в журнал, повтор раньше 45 дней не уходит', async () => {
    await prisma.systemSetting.create({ data: { key: REENGAGE_ENABLED_KEY, value: '1' } });
    const e = await student('b@reengage.test', 30);
    // Почта в тестах не настроена: отправка «failed», но для лимита нужен статус sent —
    // имитируем успешное письмо 10 дней назад.
    await prisma.emailDeliveryLog.create({
      data: {
        module: 'reengage',
        entityId: e.id,
        recipient: 'b@reengage.test',
        status: 'sent',
        provider: 'test',
        createdAt: new Date(NOW - 10 * DAY),
      },
    });
    const r = await reengageStalledLearners({ dryRun: false, now: NOW });
    expect(r.outcomes.map((o) => o.action)).toEqual(['skipped-recent']);
  });
});

describe('тексты', () => {
  it('письмо: ссылка на курс, без медицинских обещаний и запрещённых слов', () => {
    const { subject, html } = buildReengageEmail({
      name: 'Анна',
      courseTitle: 'Тело знает всё — практикум',
      courseUrl: 'https://avaterra-school.ru/portal/student/courses/c1',
      botUrl: 'https://t.me/AvaterraProBot?start=s-reengage',
      portalTitle: 'AVATERRA',
    });
    expect(subject).toContain('продолжим');
    expect(html).toContain('https://avaterra-school.ru/portal/student/courses/c1');
    expect(html).toContain('Здравствуйте, Анна!');
    expect(html).not.toMatch(/леч|калибров|гарант|исцел/i);
    expect(html).toContain('команда «Аватэрра»');
  });

  it('название с кавычками внутри не оборачивается повторно', () => {
    const { subject, html } = buildReengageEmail({
      name: null,
      courseTitle: 'Курс «Интенсив» — поток 50',
      courseUrl: 'https://avaterra-school.ru/x',
      botUrl: 'https://t.me/x',
      portalTitle: 'AVATERRA',
    });
    expect(subject.startsWith('Курс «Интенсив» — поток 50:')).toBe(true);
    expect(subject).not.toContain('««');
    expect(html).toContain('Вы начали курс «Интенсив» — поток 50');
  });

  it('контакты вырезаются из вопроса чата', () => {
    expect(maskContacts('мой телефон +7 (916) 111-22-33, почта a.b@mail.ru, ник @anna_k')).toBe(
      'мой телефон [телефон], почта [email], ник [ник]'
    );
    expect(maskContacts('сколько стоит курс 5000?')).toBe('сколько стоит курс 5000?');
  });
});
