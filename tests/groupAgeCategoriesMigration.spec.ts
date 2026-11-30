import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Pool } from 'pg';
import { setupTestDb, truncateAll } from './helpers/testDb.js';
import { groupAgeCategories } from '../src/home-groups/plan/parse.js';

/**
 * Миграция 074 запускается один раз при деплое; тут гоняем её SQL на готовых данных. Сам SQL выполняем в каждом
 * тесте: другие спеки переопределяют `normalize_group_fields()` SQL-ом старых миграций (047), а база у тестов общая.
 */
const sql = readFileSync(new URL('../migrations/074_group_age_strict.sql', import.meta.url), 'utf8');
const table = JSON.parse(readFileSync(new URL('../dashboard/data.json', import.meta.url), 'utf8')) as { groups: { age: string | null }[] };
let db: Pool;

beforeAll(async () => { db = await setupTestDb(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => { await truncateAll(db); });

const row = async (id: number) => (await db.query(`SELECT age, source FROM groups WHERE id = $1`, [id])).rows[0];

describe('миграция 074: возраст группы — строгие пятилетки', () => {
  test('касание в одной цифре пятилетку не добавляет', async () => {
    await db.query(sql);
    const cases: [string, string][] = [
      ['35-50', '36-40, 41-45, 46-50'],
      ['50-60', '51-55, 56-60'],
      ['16-25', 'подростки (до 18 лет), 18-20, 21-25'],
      ['25-35', '26-30, 31-35'],
      ['35-45 лет', '36-40, 41-45'],
      ['25-40', '26-30, 31-35, 36-40'],
      ['40-55', '41-45, 46-50, 51-55'],
      ['25-40, 40-55', '26-30, 31-35, 36-40, 41-45, 46-50, 51-55'],
      ['65+', '65+'],
      ['26-30, 21-25', '21-25, 26-30'],
    ];
    for (const [raw, want] of cases) {
      const { rows } = await db.query(`SELECT group_age_categories($1) AS c`, [raw]);
      expect(rows[0].c, raw).toBe(want);
    }
  });

  test('пересчитывает группу из исходной таблицы по номеру реестра (двойное растяжение → строгие пятилетки)', async () => {
    const id = (
      await db.query(
        `INSERT INTO groups (no, leader, direction_id, district, status, source, age)
         VALUES (2, 'Ведущий', group_direction_id('Молодежная'), 'Приморский', 'Функционирует', 'таблица',
                 '21-25, 26-30, 31-35, 36-40, 41-45, 46-50, 51-55') RETURNING id`,
      )
    ).rows[0].id;
    await db.query(sql);
    expect(await row(id)).toEqual({ age: '36-40, 41-45, 46-50', source: 'таблица' });
  });

  test('повторный запуск ничего не меняет', async () => {
    await db.query(sql);
    await db.query(sql);
    const { rows } = await db.query(`SELECT group_age_categories('35-50') AS c`);
    expect(rows[0].c).toBe('36-40, 41-45, 46-50');
  });

  test('SQL раскладывает возраст так же, как разбор подбора (`groupAgeCategories`), на всех значениях таблицы церкви', async () => {
    await db.query(sql);
    const raws = new Set<string | null>([
      ...table.groups.map((g) => g.age),
      '25', '26', '40', '41', '18', '17', '200', '40.0', '20+', 'подростки', '18-25, 65+', '30-35', '45-55 лет',
    ]);
    for (const raw of raws) {
      const { rows } = await db.query<{ c: string | null }>(`SELECT group_age_categories($1) AS c`, [raw]);
      const js = groupAgeCategories(raw);
      expect(rows[0].c, String(raw)).toBe(js.length > 0 ? js.join(', ') : null);
    }
  });
});
