import type { Pool, PoolClient } from 'pg';
import { eventId } from './calendar.js';
import { addEventDays } from './contracts.js';
import type { EventTemplate } from './message-contracts.js';
import { messageFields, replaceMessageFiles } from './messages.js';
import { EventError, eventTransaction, expectedVersion, lockEventProgram, record } from './programs.js';

const FIELDS = 'id, program_id AS "programId", title, channel, version, content';

export class EventTemplates {
  constructor(private readonly db: Pool) {}

  async list(program: string | null) {
    const { rows } = await this.db.query<EventTemplate>(
      `SELECT ${FIELDS} FROM event_templates WHERE program_id IS NULL OR program_id = $1 ORDER BY title, id LIMIT 200`, [program],
    );
    return rows;
  }

  private async get(client: PoolClient, id: string) {
    const { rows } = await client.query<EventTemplate>(`SELECT ${FIELDS} FROM event_templates WHERE id = $1`, [id]);
    if (!rows[0]) throw new EventError(404, 'Шаблон недоступен.');
    return rows[0];
  }

  async save(body: unknown, id?: string) {
    const b = record(body);
    const program = b.programId == null ? null : eventId(b.programId);
    return eventTransaction(this.db, async (client) => {
      if (program) await lockEventProgram(client, program);
      const previous = id ? await this.get(client, id) : null;
      if (previous && (previous.programId !== program || previous.version !== expectedVersion(b.version))) throw new EventError(409, 'Шаблон изменился.');
      const source = b.sourceId == null ? null : await this.get(client, eventId(b.sourceId));
      if (source && source.programId !== null && source.programId !== program && program !== null) throw new EventError(400, 'Шаблон принадлежит другой кампании.');
      const normalized = messageFields(b.content === undefined && source ? { title: b.title ?? source.title, channel: source.channel, ...source.content } : b, program ?? 'relative');
      const files = normalized.content.files;
      if (files.length) {
        const supplied = b.eventId == null ? null : eventId(b.eventId);
        const { rows } = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM event_files f WHERE f.id = ANY($1::uuid[]) AND
            (EXISTS (SELECT 1 FROM calendar_event_files WHERE event_id = $2 AND file_id = f.id)
             OR EXISTS (SELECT 1 FROM event_template_files WHERE template_id IN ($3,$4) AND file_id = f.id))`,
          [files, supplied, source?.id ?? null, previous?.id ?? null],
        );
        if (rows[0]!.n !== files.length) throw new EventError(400, 'Проверьте принадлежность вложений.');
      }
      const payload = JSON.stringify({ content: normalized.content, audience: normalized.audience });
      if (id) {
        const result = await client.query(
          'UPDATE event_templates SET title = $2, channel = $3, content = $4, version = version + 1 WHERE id = $1 AND version = $5',
          [id, normalized.title, normalized.channel, payload, previous!.version],
        );
        if (!result.rowCount) throw new EventError(409, 'Шаблон уже изменён.');
      } else {
        const { rows } = await client.query<{ id: string }>(
          'INSERT INTO event_templates (program_id,title,channel,content,source_id,source_version) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
          [program, normalized.title, normalized.channel, payload, source?.id ?? null, source?.version ?? null],
        );
        id = rows[0]!.id;
      }
      await client.query('DELETE FROM event_template_files WHERE template_id = $1', [id]);
      await client.query('INSERT INTO event_template_files SELECT $1,id,n FROM unnest($2::uuid[]) WITH ORDINALITY AS f(id,n)', [id, files]);
      return this.get(client, id);
    });
  }

  async defaults(program: string) {
    const { rows } = await this.db.query<{ defaults: Partial<Record<'leaders' | 'participants', { templateId: string; offset: number; time: string }>> }>('SELECT defaults FROM event_program_settings WHERE program_id = $1', [program]);
    return rows[0]?.defaults ?? {};
  }

  async apply(program: string, body: unknown) {
    const b = record(body);
    const templateId = eventId(b.templateId);
    const first = expectedVersion(b.first);
    const last = expectedVersion(b.last);
    const slot = b.slot;
    const time = b.time;
    const offset = b.offset;
    if (slot !== 'leaders' && slot !== 'participants') throw new EventError(400, 'Выберите группу получателей.');
    if (typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
        typeof offset !== 'number' || !Number.isInteger(offset) || Math.abs(offset) > 30 || last < first || last - first > 366) {
      throw new EventError(400, 'Проверьте диапазон дней, смещение и время.');
    }
    return eventTransaction(this.db, async (client) => {
      await lockEventProgram(client, program);
      const template = await this.get(client, templateId);
      if (template.programId !== null && template.programId !== program) throw new EventError(404, 'Шаблон недоступен.');
      await client.query(
        `INSERT INTO event_program_settings (program_id,defaults) VALUES ($1,jsonb_build_object($2::text,$3::jsonb))
         ON CONFLICT (program_id) DO UPDATE SET defaults = event_program_settings.defaults || excluded.defaults,
          version = event_program_settings.version + 1`, [program, slot, JSON.stringify({ templateId, offset, time })],
      );
      const { rows } = await client.query<{ id: string; date: string }>(
        'SELECT id, event_date::text AS date FROM calendar_events WHERE program_id = $1 AND deleted_at IS NULL AND day_index BETWEEN $2 AND $3 ORDER BY day_index FOR UPDATE',
        [program, first, last],
      );
      let filled = 0;
      for (const event of rows) {
        const local = addEventDays(event.date, offset) + 'T' + time;
        const { rows: inserted } = await client.query<{ id: string }>(
          `INSERT INTO event_messages (event_id,title,channel,content,audience,template_slot,scheduled_at,schedule_spec)
           SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE NOT EXISTS (
              SELECT 1 FROM event_messages m WHERE m.event_id = $1 AND m.audience->>'scope' = 'campaign'
                AND m.audience->'roles' = jsonb_build_array($6::text) AND m.channel = $3)
           ON CONFLICT (event_id,template_slot) DO NOTHING RETURNING id`,
          [event.id, template.title, template.channel, JSON.stringify(template.content.content), JSON.stringify(template.content.audience),
            slot, new Date(local + ':00+03:00'), JSON.stringify({ local, offset, time })],
        );
        if (inserted[0]) {
          await replaceMessageFiles(client, inserted[0].id, template.content.content.files);
          filled += 1;
        }
      }
      return { filled, skipped: rows.length - filled, missing: last - first + 1 - rows.length };
    });
  }
}
