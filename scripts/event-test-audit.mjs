// Запускается внутри контейнера: только сверка, никаких отправок или изменений БД.
import pg from 'pg';
import { createHash } from 'node:crypto';
import { readEventMessage } from '/app/dist/home-groups/events/messages.js';
import { resolveAudience } from '/app/dist/home-groups/events/audience.js';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const { rows: [queue] } = await db.query(`SELECT
    (SELECT count(*)::int FROM event_messages WHERE state = 'scheduled') AS scheduled,
    (SELECT count(*)::int FROM event_delivery_parts WHERE state IN ('pending','sending','unknown')) AS parts,
    (SELECT count(*)::int FROM deliveries WHERE status = 'pending') AS legacy,
    (SELECT count(*)::int FROM placement_notices WHERE status = 'queued') AS notices`);
  const { rows } = await db.query("SELECT id FROM event_messages WHERE title = 'Тест рассылки' AND state = 'draft'");
  if (rows.length !== 1) throw new Error('Нужен ровно один черновик «Тест рассылки».');
  const message = await readEventMessage(db, rows[0].id);
  const people = await resolveAudience(db, message);
  const valid = message.channel === 'max' && message.audience.scope === 'manual' && message.audience.include.length === 1
    && people.length === 1 && createHash('sha256').update(people[0].name).digest('hex') === '6b381c1640e8da9a03633da1fda7c681b3beaf366f20561fb43bc07ec226bd16' && people[0].address && !people[0].reason;
  if (process.argv.includes('--target')) {
    if (!valid || Object.values(queue).some(n => n !== 0)) throw new Error('Включение остановлено: очередь не пуста или получатель не совпал.');
    console.log(JSON.stringify({ message: message.id, person: people[0].personRef, address: people[0].address }));
  } else {
    console.log(JSON.stringify({ queue, selectedDraft: message.id, recipients: people.length, expectedRecipientVerified: Boolean(valid), state: message.state }));
  }
} finally { await db.end(); }
