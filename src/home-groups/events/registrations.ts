import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { mdgRequestType, type Draft, type ProfilePatch } from '../../core/fsm.js';
import { RequestsRepo } from '../../db/repos/requests.repo.js';
import { UsersRepo, type ManualRegistrationInput, type UserRow } from '../../db/repos/users.repo.js';
import { moscowDate } from './contracts.js';
import { canonicalEventUser } from './identity.js';
import { EventError, eventTransaction, lockEventProgram } from './programs.js';

export async function managedCampaigns(db: Pool): Promise<boolean> {
  const { rows } = await db.query<{ enabled: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM event_programs WHERE kind = 'campaign') AS enabled",
  );
  return rows[0]!.enabled;
}

export function savedDraft(user: UserRow, session: Draft): Draft {
  return {
    ...session, consent: user.consent_at !== null,
    fio: user.full_name ?? undefined, phone: user.phone ?? undefined, church: user.church ?? undefined,
    mdgStatus: user.mdg_status ?? undefined, location: user.location ?? undefined,
    age: user.age ?? undefined, leaderName: user.leader_name ?? undefined,
    schedule: user.schedule_raw ?? undefined, address: user.address_raw ?? undefined,
    followUp: undefined, followUpAt: undefined,
  };
}

async function assertOpen(client: PoolClient, id: string): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock_shared(hashtext('event_program_create'))");
  await lockEventProgram(client, id);
  const { rowCount } = await client.query(
    `SELECT 1 FROM event_programs WHERE id = $1 AND kind = 'campaign'
      AND $2::date BETWEEN registration_open AND registration_close`, [id, moscowDate()],
  );
  if (!rowCount) throw new EventError(409, 'Запись на эту кампанию закрыта.');
}

async function allocateNumber(client: PoolClient): Promise<number> {
  for (;;) {
    const { rows } = await client.query<{ no: number }>("SELECT nextval('registration_no_seq')::int AS no");
    const no = rows[0]!.no;
    const used = await client.query(
      'SELECT 1 FROM users WHERE registration_no = $1 UNION ALL SELECT 1 FROM event_registrations WHERE registration_no = $1', [no],
    );
    if (!used.rowCount) return no;
  }
}

async function register(client: PoolClient, program: string, user: number, draft: ProfilePatch & { hobby?: string; profession?: string; family?: string; comment?: string; preferredContact?: string }, source: 'bot' | 'manual') {
  const existing = await client.query<{ id: string; registration_no: number }>(
    'SELECT id, registration_no FROM event_registrations WHERE program_id = $1 AND user_id = $2', [program, user],
  );
  if (existing.rows[0]) {
    const prior = existing.rows[0];
    const snapshot = await client.query<{ changed: boolean }>(
      'SELECT answers IS DISTINCT FROM $2::jsonb AS changed FROM event_surveys WHERE registration_id = $1 ORDER BY submitted_at DESC, id DESC LIMIT 1',
      [prior.id, JSON.stringify(draft)],
    );
    if (snapshot.rows[0]?.changed ?? true) {
      await new UsersRepo(client).savePatch(user, draft);
      await client.query(
        'INSERT INTO event_surveys (registration_id, schema_version, source, answers) VALUES ($1,1,$2,$3)', [prior.id, source, JSON.stringify(draft)],
      );
    }
    return { id: user, number: prior.registration_no, request: null, created: false };
  }

  await new UsersRepo(client).savePatch(user, draft);
  const number = await allocateNumber(client);
  const registration = await client.query<{ id: string }>(
    `INSERT INTO event_registrations (program_id, user_id, registration_no, source)
     VALUES ($1,$2,$3,$4) RETURNING id`, [program, user, number, source],
  );
  const id = registration.rows[0]!.id;
  await client.query(
    'INSERT INTO event_surveys (registration_id, schema_version, source, answers) VALUES ($1, 1, $2, $3)', [id, source, JSON.stringify(draft)],
  );
  const type = mdgRequestType(draft.mdgStatus);
  const requests = new RequestsRepo(client);
  const request = type ? await requests.create(user, type, undefined, source === 'manual' ? 'ui' : 'бот', { program, registration: id }) : null;
  if (request && (type === 'join_group' || type === 'lead_group')) {
    await client.query(
      `UPDATE requests SET status = 'Аннулирована', cancel_reason = 'Заменена новой заявкой',
         replaced_by_request_id = $2, handled_by = 'кампания', handled_at = now()
       WHERE user_id = $1 AND id <> $2 AND type = $4 AND archived_at IS NULL
         AND status NOT IN ('Исполнена', 'Аннулирована') AND event_program_id IS DISTINCT FROM $3
         AND ($4 = 'join_group' OR EXISTS (SELECT 1 FROM event_surveys s
           WHERE s.registration_id = requests.event_registration_id AND s.answers->>'mdgStatus' = $5))`,
      [user, request.id, program, type, draft.mdgStatus],
    );
  }
  return { id: user, number, request, created: true };
}

export class EventRegistrations {
  constructor(private readonly db: Pool) {}

  async bot(program: string, user: number, draft: Draft) {
    return eventTransaction(this.db, async (client) => {
      await assertOpen(client, program);
      const { consent: _consent, followUp: _followUp, followUpAt: _followUpAt, phoneAttempts: _attempts, eventProgramId: _program, ...answers } = draft;
      return register(client, program, await canonicalEventUser(client, user), answers, 'bot');
    });
  }

  async manual(program: string, form: ManualRegistrationInput, actor: string) {
    return eventTransaction(this.db, async (client) => {
      await assertOpen(client, program);
      const matching = await client.query<{ id: number; full_name: string | null }>(
        "SELECT DISTINCT c.id,c.full_name FROM users u LEFT JOIN event_user_aliases a ON a.alias_user_id = u.id JOIN users c ON c.id = coalesce(a.canonical_user_id,u.id) WHERE person_phone_key(u.phone) = person_phone_key($1) ORDER BY c.id LIMIT 2", [form.phone],
      );
      const candidate = matching.rows[0];
      if (matching.rows.length > 1 || (candidate && candidate.full_name?.trim().toLowerCase() !== form.fio.trim().toLowerCase())) {
        throw new EventError(409, 'По этому телефону найден другой человек или несколько карточек. Сверьте данные перед регистрацией.');
      }
      const user = candidate?.id ?? (await client.query<{ id: number }>(
        `INSERT INTO users (platform, platform_user_id, chat_id, full_name, phone, registered_by, consent_at)
         VALUES ('telegram', $1, '', $2, $3, $4, now()) RETURNING id`, ['manual:' + randomUUID(), form.fio, form.phone, actor],
      )).rows[0]!.id;
      await client.query(
        'UPDATE users SET hobby = coalesce($2,hobby), profession = coalesce($3,profession), family_status = coalesce($4,family_status), admin_comment = coalesce($5,admin_comment), preferred_contact = coalesce($6,preferred_contact) WHERE id = $1',
        [user, form.hobby ?? null, form.profession ?? null, form.family ?? null, form.comment ?? null, form.preferredContact ?? null],
      );
      return register(client, program, user, {
        fio: form.fio, phone: form.phone, church: form.church ?? undefined,
        mdgStatus: form.mdgStatus ?? undefined, leaderName: form.leaderName ?? undefined,
        location: form.location ?? undefined, age: form.age ?? undefined, schedule: form.schedule ?? undefined,
        address: form.address ?? undefined, hobby: form.hobby, profession: form.profession, family: form.family,
        comment: form.comment, preferredContact: form.preferredContact,
      }, 'manual');
    });
  }
}
