import { readFileSync } from 'node:fs';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { setupTestDb, truncateAll } from './helpers/testDb.js';

let db: Pool;
const sql = readFileSync(new URL('../migrations/075_keep_exact_group_age.sql', import.meta.url), 'utf8');
beforeAll(async () => { db = await setupTestDb(); });
afterAll(async () => { await db.end(); });
beforeEach(async () => { await truncateAll(db); });

test('повторный импорт не округляет и не затирает точные границы возраста', async () => {
  await db.query(sql);
  await db.query(`INSERT INTO groups (leader, district, status, source, age) VALUES
    ('А', 'Приморский', 'Функционирует', 'ui', '45-65'),
    ('Б', 'Приморский', 'Функционирует', 'таблица', '21-45')`);
  await db.query('SELECT normalize_group_fields()');
  const { rows } = await db.query('SELECT age FROM groups ORDER BY leader');
  expect(rows.map((r) => r.age)).toEqual(['45-65', '21-45']);
});
