import type { Pool, PoolClient } from 'pg';
import { isEventDate, UUID, type CalendarEvent } from './contracts.js';
import { EventError, eventTransaction, expectedVersion, lockEventProgram, record } from './programs.js';

const FIELDS = `e.id, e.program_id AS "programId", e.event_date::text AS date, e.day_index AS day,
  e.title, e.description, e.location, e.link_url AS "linkUrl", e.link_label AS "linkLabel",
  to_char(e.starts_at, 'HH24:MI') AS "startsAt", to_char(e.ends_at, 'HH24:MI') AS "endsAt",
  e.version, p.archived_at IS NOT NULL AS archived`;
const VISIBLE = `e.deleted_at IS NULL AND (e.program_id IS NULL OR ($2 AND p.kind = 'campaign' AND p.deleted_at IS NULL))`;

export function eventId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new EventError(400, 'Неверный идентификатор.');
  return value;
}

function text(value: unknown, limit: number): string {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) throw new EventError(400, 'Проверьте текстовые поля.');
  return value.trim();
}

function time(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new EventError(400, 'Укажите время в формате ЧЧ:ММ.');
  return value;
}

export async function lockCalendarEvent(client: PoolClient, id: string): Promise<void> {
  const { rows } = await client.query<{ program_id: string | null }>(
    'SELECT program_id FROM calendar_events WHERE id = $1 AND deleted_at IS NULL', [id],
  );
  if (!rows[0]) throw new EventError(404, 'Событие недоступно.');
  if (rows[0].program_id) await lockEventProgram(client, rows[0].program_id);
  const event = await client.query('SELECT id FROM calendar_events WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
  if (event.rowCount !== 1) throw new EventError(404, 'Событие недоступно.');
}

export class EventCalendar {
  constructor(private readonly db: Pool) {}

  async month(value: unknown, campaigns: boolean, programId: string | null): Promise<CalendarEvent[]> {
    const start = typeof value === 'string' ? value + '-01' : null;
    if (!isEventDate(start)) throw new EventError(400, 'Укажите месяц в формате ГГГГ-ММ.');
    const { rows } = await this.db.query<CalendarEvent>(
      `SELECT ${FIELDS} FROM calendar_events e LEFT JOIN event_programs p ON p.id = e.program_id
       WHERE e.event_date >= $1::date AND e.event_date < $1::date + interval '1 month'
         AND ${VISIBLE} AND ($3::uuid IS NULL OR e.program_id = $3)
       ORDER BY e.event_date, e.starts_at NULLS FIRST, e.day_index NULLS LAST, e.id`, [start, campaigns, programId],
    );
    return rows;
  }

  async get(id: string, campaigns: boolean, db: Pool | PoolClient = this.db): Promise<CalendarEvent> {
    const { rows } = await db.query<CalendarEvent>(
      `SELECT ${FIELDS} FROM calendar_events e LEFT JOIN event_programs p ON p.id = e.program_id
       WHERE e.id = $1 AND ${VISIBLE}`, [id, campaigns],
    );
    if (!rows[0]) throw new EventError(404, 'Событие недоступно.');
    return rows[0];
  }

  async save(id: string | null, body: unknown): Promise<CalendarEvent> {
    const fields = record(body);
    const title = text(fields.title, 160);
    const description = text(fields.description, 12000);
    const location = text(fields.location, 300);
    const linkUrl = text(fields.linkUrl, 2048);
    const linkLabel = text(fields.linkLabel, 160);
    const starts = time(fields.startsAt);
    const ends = time(fields.endsAt);
    const { date } = fields;
    if (!isEventDate(date) || (ends !== null && (starts === null || ends <= starts))) throw new EventError(400, 'Проверьте дату и время события.');
    if (linkUrl) {
      const url = URL.canParse(linkUrl) ? new URL(linkUrl) : null;
      if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new EventError(400, 'Укажите ссылку HTTP или HTTPS.');
    }
    const values = [date, title, description, location, linkUrl, linkLabel, starts, ends];
    return eventTransaction(this.db, async (client) => {
      if (id) {
        await lockCalendarEvent(client, id);
        const current = await this.get(id, true, client);
        if (!title && current.day === null) throw new EventError(400, 'Укажите тему события.');
        if (date !== current.date) {
          const busy = await client.query("SELECT 1 FROM event_messages WHERE event_id = $1 AND state = 'started'", [id]);
          if (busy.rowCount) throw new EventError(409, 'Дата события с журналом отправок сохраняется.');
          await client.query(
            `UPDATE event_messages SET state = 'draft', version = version + 1,
               scheduled_at = scheduled_at + ($2::date - $3::date) * interval '1 day'
             WHERE event_id = $1 AND state IN ('draft', 'scheduled') AND scheduled_at IS NOT NULL`, [id, date, current.date],
          );
        }
        const updated = await client.query(
          `UPDATE calendar_events SET event_date = $1, title = $2, description = $3, location = $4, link_url = $5,
           link_label = $6, starts_at = $7, ends_at = $8, version = version + 1
           WHERE id = $9 AND version = $10`, [...values, id, expectedVersion(fields.version)],
        );
        if (!updated.rowCount) throw new EventError(409, 'Событие уже изменено. Перечитайте его перед сохранением.');
        return this.get(id, true, client);
      }
      if (!title) throw new EventError(400, 'Укажите тему события.');
      const program = fields.programId == null ? null : eventId(fields.programId);
      if (program) await lockEventProgram(client, program);
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO calendar_events (event_date, title, description, location, link_url, link_label, starts_at, ends_at, program_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [...values, program],
      );
      return this.get(inserted.rows[0]!.id, true, client);
    });
  }

  async remove(id: string, body: unknown): Promise<{ ok: true }> {
    const version = expectedVersion(record(body).version);
    return eventTransaction(this.db, async (client) => {
      await lockCalendarEvent(client, id);
      const started = await client.query("SELECT 1 FROM event_messages WHERE event_id = $1 AND state = 'started'", [id]);
      if (started.rowCount) throw new EventError(409, 'Событие с журналом отправок сохраняется.');
      const result = await client.query(
        'UPDATE calendar_events SET deleted_at = now(), version = version + 1 WHERE id = $1 AND version = $2', [id, version],
      );
      if (!result.rowCount) throw new EventError(409, 'Событие уже изменено.');
      await client.query("UPDATE event_messages SET state = 'cancelled', version = version + 1 WHERE event_id = $1", [id]);
      return { ok: true };
    });
  }
}
