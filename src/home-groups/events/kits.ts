import type { Pool, PoolClient } from 'pg';
import type { KitRow } from '../../db/repos/users.repo.js';
import { eventTransaction, lockEventProgram } from './programs.js';

export function eventKitCampaign(row: KitRow | EventKitRow): string | undefined {
  return isEventKit(row) ? `${row.campaign_title} (${row.campaign_year})` : undefined;
}

function isEventKit(row: KitRow | EventKitRow): row is EventKitRow {
  return 'campaign_id' in row;
}

export interface EventKitRow extends KitRow {
  campaign_title: string;
  campaign_year: string;
  campaign_id: string;
}

const KITS = `SELECT r.user_id AS id, r.registration_no, u.full_name, u.phone,
    k.issued_at AS kit_issued_at, k.issued_by AS kit_issued_by,
    p.title AS campaign_title, to_char(p.start_date, 'YYYY') AS campaign_year, p.id AS campaign_id
  FROM event_registrations r JOIN users u ON u.id = r.user_id JOIN event_programs p ON p.id = r.program_id
  LEFT JOIN event_kit_issues k ON k.registration_id = r.id AND k.undone_at IS NULL
  WHERE p.deleted_at IS NULL AND p.kind = 'campaign'`;

export class EventKits {
  constructor(private readonly db: Pool) {}

  async find(no: number, db: Pool | PoolClient = this.db): Promise<EventKitRow | null> {
    const { rows } = await db.query<EventKitRow>(KITS + ' AND r.registration_no = $1', [no]);
    return rows[0] ?? null;
  }

  async latest(user: number): Promise<EventKitRow | null> {
    const { rows } = await this.db.query<EventKitRow>(KITS + ' AND r.user_id = $1 ORDER BY r.registered_at DESC, r.registration_no DESC LIMIT 1', [user]);
    return rows[0] ?? null;
  }

  async stats(timeZone: string) {
    const { rows } = await this.db.query<{ registered: number; issued: number; issued_today: number }>(
      `SELECT count(r.id)::int AS registered, count(k.id)::int AS issued,
         count(k.id) FILTER (WHERE (k.issued_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date)::int AS issued_today
       FROM event_programs p LEFT JOIN event_registrations r ON r.program_id = p.id
       LEFT JOIN event_kit_issues k ON k.registration_id = r.id AND k.undone_at IS NULL
       WHERE p.kind = 'campaign' AND p.archived_at IS NULL AND p.deleted_at IS NULL GROUP BY p.id`, [timeZone],
    );
    return rows[0] ?? null;
  }

  async list(issued: boolean, limit?: number): Promise<EventKitRow[]> {
    const { rows } = await this.db.query<EventKitRow>(
      KITS + (issued ? ' AND k.issued_at IS NOT NULL' : '') + ' ORDER BY k.issued_at DESC NULLS LAST, r.registration_no LIMIT $1',
      [limit ?? null],
    );
    return rows;
  }

  async search(words: string[], limit: number): Promise<EventKitRow[]> {
    const { rows } = await this.db.query<EventKitRow>(KITS + `
      AND NOT EXISTS (SELECT 1 FROM unnest($1::text[]) word WHERE replace(lower(coalesce(u.full_name, '')), 'ё', 'е') NOT LIKE '%' || word || '%')
      ORDER BY u.full_name, r.registered_at DESC LIMIT $2`, [words, limit]);
    return rows;
  }

  async set(no: number, userId: number, actor: string, issue: boolean) {
    return eventTransaction(this.db, async (client) => {
      const row = await this.find(no, client);
      if (!row || row.id !== userId) return null;
      await lockEventProgram(client, row.campaign_id, false);
      const change = issue ? await client.query(
        `INSERT INTO event_kit_issues (registration_id, issued_by)
         SELECT id, $2 FROM event_registrations WHERE registration_no = $1
         ON CONFLICT (registration_id) WHERE undone_at IS NULL DO NOTHING`, [no, actor],
      ) : await client.query(
        `UPDATE event_kit_issues k SET undone_at = now(), undone_by = $2
         FROM event_registrations r WHERE r.registration_no = $1 AND k.registration_id = r.id AND k.undone_at IS NULL`, [no, actor],
      );
      return { changed: change.rowCount === 1, row: (await this.find(no, client))! };
    });
  }
}
