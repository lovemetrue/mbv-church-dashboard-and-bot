import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Pool } from 'pg';
import type { EventFile } from './contracts.js';
import { EventCalendar, lockCalendarEvent } from './calendar.js';
import { EventError, eventTransaction } from './programs.js';
import { readEventMessage } from './messages.js';

export const EVENT_FILE_LIMIT = 20 * 1024 * 1024;
type Mime = 'image/jpeg' | 'image/png' | 'application/pdf';


export function eventFilePath(storage: string, key: string): string {
  return join(storage, key);
}

function sniff(bytes: Buffer): Mime {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  throw new EventError(400, 'Поддерживаются изображения PNG, JPEG и PDF.');
}

function filename(value: string): string {
  const clean = value.normalize('NFC').replace(/[\x00-\x1f\x7f/\\]/g, '_').trim();
  if (!clean || clean.length > 200) throw new EventError(400, 'Проверьте имя файла.');
  return clean;
}

export class EventFiles {
  private readonly calendar: EventCalendar;

  constructor(private readonly db: Pool, private readonly storage: string | undefined) {
    this.calendar = new EventCalendar(db);
  }

  async list(id: string, campaigns: boolean): Promise<EventFile[]> {
    await this.calendar.get(id, campaigns);
    const { rows } = await this.db.query<EventFile>(
      `SELECT f.id, f.filename, f.mime, f.byte_size AS size FROM event_files f
       JOIN calendar_event_files l ON l.file_id = f.id WHERE l.event_id = $1 ORDER BY f.created_at, f.id`, [id],
    );
    return rows;
  }

  async open(id: string, file: string, campaigns: boolean) {
    await this.calendar.get(id, campaigns);
    const { rows } = await this.db.query<EventFile & { storage_key: string }>(
      `SELECT f.id, f.filename, f.mime, f.byte_size AS size, f.storage_key FROM event_files f
       JOIN calendar_event_files l ON l.file_id = f.id WHERE l.event_id = $1 AND f.id = $2`, [id, file],
    );
    return this.stream(rows[0]);
  }

  private async stream(entry: (EventFile & { storage_key: string }) | undefined) {
    if (!entry) throw new EventError(404, 'Файл недоступен.');
    if (!this.storage) throw new EventError(503, 'Хранилище материалов не настроено.');
    const stream = createReadStream(eventFilePath(this.storage, entry.storage_key));
    await new Promise<void>((resolve, reject) => {
      stream.once('open', () => resolve());
      stream.once('error', reject);
    }).catch(() => { throw new EventError(503, 'Не удалось открыть оригинал.'); });
    return { entry, stream };
  }

  async upload(id: string, value: string, req: IncomingMessage, actor: string, forMessage = false): Promise<EventFile> {
    if (!this.storage) throw new EventError(503, 'Хранилище материалов не настроено.');
    const storage = this.storage;
    const name = filename(value);
    if (req.headers['content-type'] !== 'application/octet-stream') throw new EventError(400, 'Не удалось прочитать файл.');
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > EVENT_FILE_LIMIT) throw new EventError(413, 'Размер файла превышает 20 МБ.');
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req.iterator({ destroyOnReturn: false })) {
      const bytes = part as Buffer;
      size += bytes.length;
      if (size > EVENT_FILE_LIMIT) {
        req.resume();
        throw new EventError(413, 'Размер файла превышает 20 МБ.');
      }
      parts.push(bytes);
    }
    const bytes = Buffer.concat(parts, size);
    const mime = sniff(bytes);
    const key = randomUUID();
    await mkdir(storage, { recursive: true });
    const path = eventFilePath(storage, key);
    await writeFile(path, bytes, { flag: 'wx' });
    try {
      return await eventTransaction(this.db, async (client) => {
        const original = forMessage ? await readEventMessage(client, id) : null;
        await lockCalendarEvent(client, original?.eventId ?? id);
        const message = original ? await readEventMessage(client, id) : null;
        if (message && (message.state !== 'draft' || message.content.files.length >= 10)) {
          throw new EventError(409, 'Новые вложения можно загрузить в черновик с количеством файлов меньше десяти.');
        }
        const { rows } = await client.query<EventFile>(
          `INSERT INTO event_files (storage_key, filename, mime, byte_size, sha256, created_by)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, filename, mime, byte_size AS size`,
          [key, name, mime, size, createHash('sha256').update(bytes).digest('hex'), actor],
        );
        if (message) {
          await client.query('INSERT INTO event_message_files (message_id,file_id,position) VALUES ($1,$2,$3)',
            [id, rows[0]!.id, message.content.files.length + 1]);
          await client.query(
            "UPDATE event_messages SET content = jsonb_set(content, '{files}', (content->'files') || to_jsonb($2::text)), version = version + 1 WHERE id = $1",
            [id, rows[0]!.id],
          );
        } else {
          await client.query('INSERT INTO calendar_event_files (event_id,file_id) VALUES ($1,$2)', [id, rows[0]!.id]);
          await client.query('UPDATE calendar_events SET version = version + 1 WHERE id = $1', [id]);
        }
        return rows[0]!;
      });
    } catch (error) {
      await unlink(path).catch(() => undefined);
      throw error;
    }
  }

  async messageFiles(id: string): Promise<EventFile[]> {
    await readEventMessage(this.db, id);
    const { rows } = await this.db.query<EventFile>(
      `SELECT f.id, f.filename, f.mime, f.byte_size AS size FROM event_files f
       JOIN event_message_files l ON l.file_id = f.id WHERE l.message_id = $1 ORDER BY l.position`, [id],
    );
    return rows;
  }

  async messageFile(id: string, file: string) {
    await readEventMessage(this.db, id);
    const { rows } = await this.db.query<EventFile & { storage_key: string }>(
      `SELECT f.id, f.filename, f.mime, f.byte_size AS size, f.storage_key FROM event_files f
       JOIN event_message_files l ON l.file_id = f.id WHERE l.message_id = $1 AND f.id = $2`, [id, file],
    );
    return this.stream(rows[0]);
  }

  async detach(id: string, file: string): Promise<{ ok: true }> {
    return eventTransaction(this.db, async (client) => {
      await lockCalendarEvent(client, id);
      await client.query('DELETE FROM calendar_event_files WHERE event_id = $1 AND file_id = $2', [id, file]);
      await client.query('UPDATE calendar_events SET version = version + 1 WHERE id = $1', [id]);
      return { ok: true };
    });
  }
}
