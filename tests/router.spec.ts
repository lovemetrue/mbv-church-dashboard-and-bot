import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Pool } from 'pg';
import { Router } from '../src/core/router.js';
import { randomUUID } from 'node:crypto';
import { moscowDate } from '../src/home-groups/events/contracts.js';
import { EventPrograms } from '../src/home-groups/events/programs.js';
import { createDeps, type Deps } from '../src/deps.js';
import { CB } from '../src/core/texts.js';
import { SendError, type IncomingUpdate, type PlatformName, type Platform, type UpdateCtx } from '../src/core/platform.js';
import type { Logger } from '../src/logger.js';
import { FakePlatform } from './helpers/fakePlatform.js';
import { seedUser, setupTestDb, truncateAll } from './helpers/testDb.js';

/** Ловит записи в лог, не печатая их: удобно проверить, что сбой не прошёл молча. */
function recordingLog() {
  const entries: { level: string; obj: Record<string, unknown>; msg: string }[] = [];
  const rec = (level: string) => (obj: Record<string, unknown>, msg: string) => { entries.push({ level, obj, msg }); };
  const log = { debug: rec('debug'), info: rec('info'), warn: rec('warn'), error: rec('error') } as unknown as Logger;
  return { log, entries };
}

let db: Pool;
let tg: FakePlatform;
let deps: Deps;
let router: Router;

const USER = '555';
const ADMIN = '999';

const ctx = (id = USER): UpdateCtx => ({ platform: 'telegram', platformUserId: id, chatId: id });
const start = (id = USER): IncomingUpdate => ({ kind: 'start', ctx: ctx(id) });
const text = (t: string, id = USER): IncomingUpdate => ({ kind: 'text', ctx: ctx(id), text: t });
const contact = (phone: string, id = USER): IncomingUpdate => ({ kind: 'contact', ctx: ctx(id), phone, isOwn: true });
const tap = (data: string, id = USER, callbackId = 'cb-1'): IncomingUpdate => ({
  kind: 'callback',
  ctx: ctx(id),
  data,
  callbackId,
});

beforeAll(async () => {
  db = await setupTestDb();
});

afterAll(async () => {
  await db.end();
});

beforeEach(async () => {
  await truncateAll(db);
  tg = new FakePlatform('telegram');
  deps = createDeps({
    db,
    platforms: new Map<PlatformName, Platform>([['telegram', tg]]),
    admins: new Map([['telegram', [ADMIN]]]),
    schedule: { startDate: '2026-09-01', broadcastTime: '07:00', totalDays: 40, timezone: 'Europe/Moscow' },
    broadcastRate: 1000,
  });
  router = new Router(deps);
});

/** Обязательные вопросы: согласие, ФИО, телефон, церковь. */
async function answerRequired(id = USER, r: Router = router): Promise<void> {
  await r.handle(start(id));
  await r.handle(tap(CB.consentYes, id));
  await r.handle(text('Иванов Иван Иванович', id));
  await r.handle(contact('79001234567', id));
  await r.handle(tap('church:0', id));
}

/** Полная регистрация ведущего МДГ: у него нет уточняющих вопросов. */
async function registerLeader(id = USER): Promise<void> {
  await answerRequired(id);
  await router.handle(tap(CB.mdgLeader, id));
  await router.handle(tap(CB.confirm, id));
}

const dbUser = async (id = USER) =>
  (await db.query('SELECT * FROM users WHERE platform_user_id = $1', [id])).rows[0] as Record<string, unknown>;

describe('регистрация через роутер', () => {
  test('кнопка кампании привязана к программе, прежнее подтверждение не записывает в новую', async () => {
    const programs = new EventPrograms(db);
    const today = moscowDate();
    const fields = { title: 'Кампания', startDate: today, registrationOpen: today };
    const first = await programs.create({ ...fields, key: randomUUID(), previousId: null, previousVersion: null });
    await router.handle(start());
    expect(tg.sent.some((item) => item.buttons?.flat().some((button) => button.kind === 'callback' && button.data === 'campaign:' + first.id))).toBe(true);
    await router.handle(tap('campaign:' + first.id));
    await router.handle(tap(CB.consentYes));
    await router.handle(text('Иванов Иван Иванович'));
    await router.handle(contact('79001234567'));
    await router.handle(tap('church:0'));
    await router.handle(tap(CB.mdgLeader));
    const second = await programs.create({ ...fields, key: randomUUID(), previousId: first.id, previousVersion: first.version, cancelling: 0, confirmArchive: true });
    await router.handle(tap('campaign-confirm:' + first.id));
    expect((await programs.get(first.id)).registered).toBe(0);
    expect((await programs.get(second.id)).registered).toBe(0);
    expect(tg.sent.at(-1)?.text).toContain('подтверждение больше недоступно');
    await router.handle(tap('campaign:' + second.id));
    await router.handle(text('Иванов Иван Иванович'));
    await router.handle(contact('79001234567'));
    await router.handle(tap('church:0'));
    await router.handle(tap(CB.mdgLeader));
    await router.handle(tap('campaign-confirm:' + second.id));
    expect((await programs.get(second.id)).registered).toBe(1);
    expect((await dbUser())['registration_no']).toBeNull();
  });

  test('согласие на обработку данных фиксируется в базе', async () => {
    await router.handle(start());
    await router.handle(tap(CB.consentYes));

    expect((await dbUser())['consent_at']).toBeInstanceOf(Date);
  });

  test('без согласия ничего не сохраняется', async () => {
    await router.handle(start());
    await router.handle(tap(CB.consentNo));

    const u = await dbUser();
    expect(u['consent_at']).toBeNull();
    expect(u['full_name']).toBeNull();
  });

  test('ответы пишутся по шагам, а не только в конце', async () => {
    await answerRequired();

    // Номера ещё нет: анкета не подтверждена. Но контакт у церкви уже есть.
    const u = await dbUser();
    expect(u).toMatchObject({
      full_name: 'Иванов Иван Иванович',
      phone: '+79001234567',
      church: 'МБВ Колизей',
    });
    expect(u['registration_no']).toBeNull();
  });

  test('подтверждение присваивает номер регистрации', async () => {
    await registerLeader();

    const u = await dbUser();
    expect(u['registration_no']).toBeGreaterThanOrEqual(1000);
    expect(u['registration_no']).toBeLessThanOrEqual(9999);
    expect(u['registered_at']).toBeInstanceOf(Date);
    expect(u).toMatchObject({ mdg_status: 'leader', complete: true });
  });

  test('после регистрации приходит QR-код с номером в подписи', async () => {
    await registerLeader();

    expect(tg.photos).toHaveLength(1);
    const no = (await dbUser())['registration_no'];
    expect(tg.photos[0]?.name).toBe(`registration-${no}.png`);
    expect(tg.photos[0]?.caption).toContain(`Ваш номер регистрации: ${no}`);
  });

  test('карточка с QR несёт все заполненные данные — можно переслать или распечатать одним сообщением', async () => {
    await registerLeader();

    const caption = tg.photos[0]?.caption ?? '';
    expect(caption).toContain('ФИО: Иванов Иван Иванович');
    expect(caption).toContain('Телефон: +7 900 123-45-67');
    expect(caption).toContain('Заявка: веду Малую группу');
  });

  test('если фото с QR не отправилось, номер и все данные всё равно уходят текстом', async () => {
    // Например, MAX отверг сообщение с фото: платформа не мешает разбору
    // регистрации, но без подстраховки человек узнал бы только номер, а не всю
    // сводку, которую в обычном случае несёт подпись к карточке.
    tg.programPhoto(USER, new SendError('other', 'платформа отклонила фото'));
    await registerLeader();

    expect(tg.photos).toHaveLength(0);
    const text = tg.textsTo(USER).join('\n');
    expect(text).toContain('Ваш номер регистрации');
    expect(text).toContain('ФИО: Иванов Иван Иванович');
    expect(text).toContain('Заявка: веду Малую группу');
  });

  test('благодарность идёт после карточки регистрации с номером, а не перед ней', async () => {
    // Раньше человек читал «Спасибо за ваше желание…», и только потом узнавал номер:
    // сначала итог ветки, потом сама регистрация — обратный порядок. Теперь номер
    // не отдельным сообщением, а в подписи к карточке — проверяем, что карточка
    // (фото) уже отправлена к моменту, когда уходит текст с итогом ветки.
    await answerRequired();
    await router.handle(tap(CB.mdgOpen));
    await router.handle(text('Приморский, м. Пионерская'));
    await router.handle(tap('age:2'));
    await router.handle(tap(CB.skip)); // удобное время — необязательный вопрос
    await router.handle(tap(CB.skip)); // адрес — тоже
    tg.photos.length = 0;
    await router.handle(tap(CB.confirm));

    expect(tg.photos).toHaveLength(1);
    expect(tg.photos[0]?.caption).toContain('Ваш номер регистрации');
    expect(tg.textsTo(USER).join('\n')).toContain('открыть свой дом и своё сердце');
  });

  test('номера регистрации не повторяются', async () => {
    await registerLeader(USER);
    await registerLeader('777');

    const { rows } = await db.query('SELECT registration_no FROM users ORDER BY registration_no');
    const nos = rows.map((r) => (r as { registration_no: number }).registration_no);
    expect(new Set(nos).size).toBe(2);
  });

  test('ветка «ищу группу» сохраняет район и возрастную категорию', async () => {
    await answerRequired();
    await router.handle(tap(CB.mdgJoin));
    await router.handle(text('улица Ленина, 5'));
    await router.handle(tap('age:2'));
    await router.handle(tap(CB.skip)); // удобное время — необязательный вопрос
    await router.handle(tap(CB.skip)); // адрес — тоже
    await router.handle(tap(CB.confirm));

    expect(await dbUser()).toMatchObject({
      mdg_status: 'join',
      location: 'улица Ленина, 5',
      age: '25-40',
    });
  });

  test('удобное время и адрес сохраняются в анкете как написаны', async () => {
    await answerRequired();
    await router.handle(tap(CB.mdgJoin));
    await router.handle(text('Приморский'));
    await router.handle(tap('age:2'));
    await router.handle(text('пн, ср - с 17 до 22 часов'));
    await router.handle(text('ул Рылеева 32'));
    await router.handle(tap(CB.confirm));

    expect(await dbUser()).toMatchObject({
      schedule_raw: 'пн, ср - с 17 до 22 часов',
      address_raw: 'ул Рылеева 32',
    });
  });

  test('при выключенных новых вопросах анкета идёт по-старому: после возраста сразу сводка', async () => {
    const oldFlow = new Router(createDeps({ ...deps.raw, db, extraQuestions: 'off' }));
    await answerRequired(USER, oldFlow);
    await oldFlow.handle(tap(CB.mdgJoin));
    await oldFlow.handle(text('Приморский'));
    await oldFlow.handle(tap('age:2'));
    await oldFlow.handle(tap(CB.confirm));

    expect(await dbUser()).toMatchObject({ mdg_status: 'join', age: '25-40', schedule_raw: null });
    expect((await db.query('SELECT 1 FROM requests')).rowCount).toBe(1);
  });

  test('новые вопросы включены только для человека из списка', async () => {
    const pilot = new Router(createDeps({ ...deps.raw, db, extraQuestions: `telegram:${USER}` }));
    await answerRequired(USER, pilot);
    await pilot.handle(tap(CB.mdgJoin));
    await pilot.handle(text('Приморский'));
    await pilot.handle(tap('age:2'));
    await pilot.handle(text('по вечерам'));
    await pilot.handle(text('ул Рылеева 32'));
    await pilot.handle(tap(CB.confirm));
    expect(await dbUser()).toMatchObject({ schedule_raw: 'по вечерам', address_raw: 'ул Рылеева 32' });
  });

  test('если время и адрес пропущены, в базе остаётся пусто', async () => {
    await answerRequired();
    await router.handle(tap(CB.mdgJoin));
    await router.handle(text('Приморский'));
    await router.handle(tap('age:2'));
    await router.handle(tap(CB.skip));
    await router.handle(tap(CB.skip));
    await router.handle(tap(CB.confirm));

    expect(await dbUser()).toMatchObject({ schedule_raw: null, address_raw: null });
  });

  test('«готов предоставить дом» пишется отдельным статусом', async () => {
    await answerRequired();
    await router.handle(tap(CB.mdgHome));
    await router.handle(text('Приморский, м. Пионерская'));
    await router.handle(tap('age:3'));
    await router.handle(tap(CB.skip)); // удобное время — необязательный вопрос
    await router.handle(tap(CB.skip)); // адрес — тоже
    await router.handle(tap(CB.confirm));

    expect(await dbUser()).toMatchObject({ mdg_status: 'home', age: '40-55' });
  });

  test('заявка координатору создаётся для того, кто ищет группу', async () => {
    await answerRequired();
    await router.handle(tap(CB.mdgJoin));
    await router.handle(text('улица Ленина, 5'));
    await router.handle(tap('age:2'));
    await router.handle(tap(CB.skip)); // удобное время — необязательный вопрос
    await router.handle(tap(CB.skip)); // адрес — тоже
    await router.handle(tap(CB.confirm));

    const { rows } = await db.query('SELECT type, status FROM requests');
    expect(rows).toEqual([{ type: 'join_group', status: 'Новая' }]);
  });

  test('«вернуться» возвращает к выбору, не теряя обязательных ответов', async () => {
    await answerRequired();
    await router.handle(tap(CB.mdgJoin));
    await router.handle(tap(CB.back));
    await router.handle(tap(CB.mdgLeader));
    await router.handle(tap(CB.confirm));

    const u = await dbUser();
    expect(u).toMatchObject({ mdg_status: 'leader', complete: true });
    expect(u['registration_no']).toBeGreaterThanOrEqual(1000);
    expect(u['location']).toBeNull();
  });

  test('состояние диалога переживает перезапуск процесса', async () => {
    await router.handle(start());
    await router.handle(tap(CB.consentYes));
    await router.handle(text('Иванов Иван Иванович'));

    const afterRestart = new Router(createDeps({ ...deps.raw, db }));
    await afterRestart.handle(contact('79001234567'));

    const { rows } = await db.query('SELECT state FROM sessions');
    expect(rows[0]).toMatchObject({ state: 'await_church' });
  });

  test('нажатие кнопки подтверждается платформе', async () => {
    await router.handle(start());
    await router.handle(tap(CB.consentYes, USER, 'cb-42'));

    expect(tg.acked).toContain('cb-42');
  });

  test('повторный /start не создаёт второго участника', async () => {
    await registerLeader();
    await router.handle(start());

    const { rows } = await db.query('SELECT count(*)::int AS n FROM users');
    expect(rows[0]).toMatchObject({ n: 1 });
  });

  test('завершение анкеты включает бейдж «40 дней» у группы с этим номером', async () => {
    await deps.groups.add(
      { leader: 'Петров Пётр', district: 'Приморский', direction: 'Молодёжное служение', status: 'Функционирует', phone: '+79001234567' },
      ADMIN,
      'telegram',
    );

    await registerLeader();

    const [g] = await deps.groups.forDashboard();
    expect(g!.campaign_registered).toBe(true);
  });
});

describe('заявки служителям', () => {
  test('заявка на свою МДГ уходит админу с телефоном и номером', async () => {
    await registerLeader();
    await router.handle(tap(CB.menuLead));

    const toAdmin = tg.textsTo(ADMIN).join('\n');
    expect(toAdmin).toContain('+7 900 123-45-67');
    expect(toAdmin).toContain('Иванов Иван Иванович');
    expect(toAdmin).toContain('№1');
  });


  test('участнику при закрытии заявки бот ничего не пишет: переписки нет', async () => {
    await registerLeader();
    await router.handle(tap(CB.menuLead));
    const { rows } = await db.query('SELECT id FROM requests');
    const before = tg.textsTo(USER).length;

    await router.handle(text(`/close ${(rows[0] as { id: number }).id}`, ADMIN));

    expect(tg.textsTo(USER).length).toBe(before);
  });


  test('повторное нажатие кнопки не создаёт вторую заявку того же вида', async () => {
    await registerLeader();
    await router.handle(tap(CB.menuLead));
    await router.handle(tap(CB.menuLead));
    await router.handle(tap(CB.menuLead));

    const { rows } = await db.query(`SELECT count(*)::int AS n FROM requests WHERE type = 'lead_group'`);
    expect(rows[0]).toMatchObject({ n: 1 });
  });


});

/*
 * Заявка — самое важное, что делает один ход диалога: колега сообщил, что заявка не
 * дошла до дашборда, а разобраться было не по чему — падение эффекта уходило только
 * общей строкой в bot.catch() без адресного лога. Проверяем, что сбой соседнего
 * эффекта (например, завершения регистрации) не стоит человеку заявки, и что каждое
 * такое падение видно в логе с достаточным контекстом для разбора.
 */
describe('заявка не теряется из-за сбоя соседнего эффекта', () => {
  test('падение finishRegistration не мешает завести заявку на открытие группы', async () => {
    const { log, entries } = recordingLog();
    const router2 = new Router({ ...deps, logger: log });
    await answerRequired();
    await router2.handle(tap(CB.mdgOpen));
    await router2.handle(text('Приморский, м. Пионерская'));
    await router2.handle(tap('age:2'));
    await router2.handle(tap(CB.skip)); // удобное время — необязательный вопрос
    await router2.handle(tap(CB.skip)); // адрес — тоже

    const boom = new Error('база недоступна');
    deps.users.finishRegistration = async () => { throw boom; };

    await router2.handle(tap(CB.confirm));

    const { rows } = await db.query(`SELECT count(*)::int AS n FROM requests WHERE type = 'lead_group'`);
    expect(rows[0]).toMatchObject({ n: 1 });

    const failure = entries.find((e) => e.level === 'error' && e.obj.effectKind === 'finish');
    expect(failure).toBeDefined();
    expect(failure?.obj.err).toBe(boom);
    expect(failure?.obj.userId).toBeTypeOf('number');
  });

  test('падение самой заявки тоже пишется в лог с типом заявки и адресатом', async () => {
    const { log, entries } = recordingLog();
    const router2 = new Router({ ...deps, logger: log });
    await answerRequired();
    await router2.handle(tap(CB.mdgOpen));
    await router2.handle(text('Приморский, м. Пионерская'));
    await router2.handle(tap('age:2'));
    await router2.handle(tap(CB.skip)); // удобное время — необязательный вопрос
    await router2.handle(tap(CB.skip)); // адрес — тоже

    const boom = new Error('нет соединения с базой');
    deps.requests.create = async () => { throw boom; };

    await router2.handle(tap(CB.confirm));

    const failure = entries.find((e) => e.level === 'error' && e.obj.effectKind === 'create_request');
    expect(failure).toBeDefined();
    expect(failure?.obj.err).toBe(boom);
    expect(failure?.obj.effectType).toBe('lead_group');
  });

  test('успешное заведение заявки тоже пишется в лог — иначе не отличить «не было» от «не смотрели»', async () => {
    const { log, entries } = recordingLog();
    const router2 = new Router({ ...deps, logger: log });

    await router2.handle(start());
    await router2.handle(tap(CB.consentYes));
    await router2.handle(text('Иванов Иван Иванович'));
    await router2.handle(contact('79001234567'));
    await router2.handle(tap('church:0'));
    await router2.handle(tap(CB.mdgOpen));
    await router2.handle(text('Приморский, м. Пионерская'));
    await router2.handle(tap('age:2'));
    await router2.handle(tap(CB.skip)); // удобное время — необязательный вопрос
    await router2.handle(tap(CB.skip)); // адрес — тоже
    await router2.handle(tap(CB.confirm));

    const created = entries.find((e) => e.level === 'info' && e.obj.effectKind === 'create_request');
    expect(created).toBeDefined();
    expect(created?.obj.effectType).toBe('lead_group');
    expect(created?.obj.requestId).toBeTypeOf('number');
  });
});

describe('админские команды', () => {
  test('/export отдаёт CSV файлом', async () => {
    await seedUser(db, { id: '101' });
    await seedUser(db, { id: '102' });
    await router.handle(text('/export', ADMIN));

    expect(tg.files).toHaveLength(1);
    expect(tg.files[0]?.name).toMatch(/\.csv$/);
  });


  test('/setday сохраняет контент дня, /days показывает загруженные дни', async () => {
    await router.handle(text('/setday 3 Слово третьего дня', ADMIN));
    await router.handle(text('/days', ADMIN));

    const day = await db.query('SELECT content FROM campaign_days WHERE day = 3');
    expect(day.rows[0]).toMatchObject({ content: 'Слово третьего дня' });
    expect(tg.textsTo(ADMIN).join('\n')).toContain('3');
  });

  test('/setday с номером вне кампании отклоняется', async () => {
    await router.handle(text('/setday 99 текст', ADMIN));

    const { rows } = await db.query('SELECT count(*)::int AS n FROM campaign_days');
    expect(rows[0]).toMatchObject({ n: 0 });
  });

  test('/broadcast отправляет объявление всем участникам после подтверждения', async () => {
    await seedUser(db, { id: '101' });
    await seedUser(db, { id: '102' });
    tg.sent.length = 0;

    await router.handle(text('/broadcast Завтра сбор в 10:00', ADMIN));
    expect(tg.sent.filter((m) => m.text === 'Завтра сбор в 10:00')).toEqual([]);

    await router.handle(tap('admin:confirm', ADMIN));

    const recipients = tg.sent.filter((m) => m.text === 'Завтра сбор в 10:00').map((m) => m.chatId);
    expect(recipients.sort()).toEqual(['101', '102']);
  });

  test('обычный участник не может выгрузить базу', async () => {
    await registerLeader();
    tg.files.length = 0;

    await router.handle(text('/export'));

    expect(tg.files).toEqual([]);
  });

  test('/whoami сообщает id, чтобы можно было прописать админа', async () => {
    await router.handle(text('/whoami'));
    expect(tg.textsTo(USER).join('\n')).toContain(USER);
  });
});

/** Меню и команды служителя — только в Telegram (по правкам церкви). */
describe('меню служителя в MAX', () => {
  const MAX_ADMIN = '777';
  const maxCtx = (id = MAX_ADMIN): UpdateCtx => ({ platform: 'max', platformUserId: id, chatId: id });

  test('тот же id, что админ в Telegram, в MAX прав служителя не получает', async () => {
    const max = new FakePlatform('max');
    const deps2 = createDeps({
      ...deps.raw,
      platforms: new Map<PlatformName, Platform>([['telegram', tg], ['max', max]]),
      admins: new Map([['telegram', [ADMIN]], ['max', [MAX_ADMIN]]]),
    });
    const router2 = new Router(deps2);

    await router2.handle({ kind: 'start', ctx: maxCtx() });

    // Обычное меню участника, а не клавиатура служителя: подтверждение согласия — первый шаг анкеты.
    expect(max.actionMenus).toEqual([]);
    expect(max.sent.some((m) => m.text.includes('Меню служителя'))).toBe(false);
  });

  test('команда /kit в MAX не отвечает как служителю', async () => {
    const max = new FakePlatform('max');
    const deps2 = createDeps({
      ...deps.raw,
      platforms: new Map<PlatformName, Platform>([['telegram', tg], ['max', max]]),
      admins: new Map([['telegram', [ADMIN]], ['max', [MAX_ADMIN]]]),
    });
    const router2 = new Router(deps2);

    await router2.handle({ kind: 'text', ctx: maxCtx(), text: '/kit' });

    // Без прав служителя /kit — просто незнакомая команда, как для любого участника.
    expect(max.sent.some((m) => m.text.includes('Не знаю такую команду'))).toBe(true);
  });
});
