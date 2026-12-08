import type { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
import { MaxError } from '@maxhub/max-bot-api';
import { SendError } from '../../core/platform.js';
import type { MaxAdapter } from '../../adapters/max.adapter.js';
import type { Mailer } from '../../platform/mail/mailer.js';
import { eventFilePath } from './files.js';
import type { DeliveryResult, EventTransport } from './worker.js';

export function eventTransport(db: Pool, storage: string | undefined, max: MaxAdapter | undefined, mail: Mailer): EventTransport {
  const attachment = async (id: string) => {
    if (!storage) throw new Error('хранилище не настроено');
    const { rows } = await db.query<{ filename: string; storage_key: string; mime: string }>(
      'SELECT filename, storage_key, mime FROM event_files WHERE id = $1', [id],
    );
    const row = rows[0];
    if (!row) throw new Error('нет файла');
    return { name: row.filename, mime: row.mime, content: await readFile(eventFilePath(storage, row.storage_key)) };
  };

  return async (job): Promise<DeliveryResult> => {
    const part = job.payload;
    const ids = part.kind === 'email' ? part.files : part.kind === 'file' ? [part.id] : [];
    const files = await Promise.all(ids.map(attachment)).catch(() => null);
    if (!files) return { state: 'retry', afterMs: 20000 };
    try {
      if (part.kind === 'email' && mail.sendEvent) {
        const id = await mail.sendEvent({
          to: job.address, subject: part.subject, text: part.text,
          files: files.map((file) => ({ filename: file.name, content: file.content, contentType: file.mime })),
        });
        return { state: 'accepted', id };
      }
      if (part.kind !== 'email' && max) {
        const id = await max.sendCampaignPart(job.address, part.kind === 'file' ? { file: files[0]! } : { text: part.text });
        return { state: 'accepted', id };
      }
      return { state: 'retry', afterMs: 30000 };
    } catch (error) {
      if (error instanceof SendError) {
        if (error.kind === 'rate_limited') return { state: 'retry', afterMs: error.retryAfterMs ?? 5000 };
        if (error.kind === 'blocked' || error.kind === 'not_found') return { state: 'failed', code: error.kind };
        if (error.cause instanceof MaxError && error.cause.status >= 400 && error.cause.status < 500) {
          return { state: 'failed', code: 'max_' + error.cause.status };
        }
      }
      const code = (error as { responseCode?: unknown } | null)?.responseCode;
      if (job.channel === 'email' && typeof code === 'number') {
        if (code >= 400 && code < 500) return { state: 'retry', afterMs: 20000 };
        if (code >= 500 && code < 600) return { state: 'failed', code: 'smtp_' + code };
      }
      return { state: 'unknown', code: 'transport_unknown' };
    }
  };
}
