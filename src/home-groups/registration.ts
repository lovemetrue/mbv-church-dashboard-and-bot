import { parseRegistrationForm } from '../dashboard/forms.js';
import { mdgRequestType } from '../core/fsm.js';
import { qrPng } from '../core/qr.js';
import type { AuditRepo } from '../db/repos/audit.repo.js';
import type { RequestsRepo, RequestWithUser } from '../db/repos/requests.repo.js';
import type { UsersRepo } from '../db/repos/users.repo.js';
import type { RegistrationCardInfo } from '../dashboard/registrationCard.js';
import type { ActionError, CreateRegistrationOk } from './contracts.js';
import { fieldsToForm } from './create.js';
import { EventError, EventPrograms } from './events/programs.js';
import { EventRegistrations, managedCampaigns } from './events/registrations.js';
import { EventKits, eventKitCampaign } from './events/kits.js';
import type { Pool } from 'pg';

export type RegistrationOutcome =
  | CreateRegistrationOk
  | { ok: false; error: ActionError['error']; message: string };

/**
 * Регистрация участника служителем (для тех, кто заполнил анкету на бумаге и своего чата с ботом не имеет)
 * и то, что к ней прилагается: QR и данные для печатной карточки.
 *
 * Правила те же, что у «Участник (регистрация)» старого дашборда: форма разбирается теми же функциями,
 * а ответ про Малую группу заводит заявку (`mdgRequestType`) — иначе человек, зарегистрированный вручную,
 * пропал бы из «Заявок». Заявка помечается `origin='ui'`, а служитель получает то же уведомление, что и
 * при заявке из чата.
 */
export function createRegistrar(deps: {
  users: Pick<UsersRepo, 'createManual' | 'findById'>;
  db?: Pool;
  requests: Pick<RequestsRepo, 'create'>;
  audit: Pick<AuditRepo, 'write'>;
  /** Уведомление служителю о заявке; не должно бросать (см. `notifierFromEnv`). */
  notify: (request: RequestWithUser) => Promise<void>;
}) {
  return {
    async campaignId(): Promise<string | null | undefined> {
      if (!deps.db || !await managedCampaigns(deps.db)) return undefined;
      return (await new EventPrograms(deps.db).openRegistration())?.id ?? null;
    },
    async register(body: unknown, actor: string): Promise<RegistrationOutcome> {
      const form = fieldsToForm(body);
      if (typeof form === 'string') return { ok: false, error: 'bad_request', message: form };
      const parsed = parseRegistrationForm(form);
      if (!parsed.ok) return { ok: false, error: 'bad_request', message: parsed.error };

      if (deps.db && await managedCampaigns(deps.db)) {
        const open = await new EventPrograms(deps.db).openRegistration();
        if (!open) return { ok: false, error: 'bad_request', message: 'Запись на кампанию закрыта.' };
        if (form.get('campaignId') !== open.id) return { ok: false, error: 'conflict', message: 'Кампания изменилась. Откройте форму регистрации заново.' };
        try {
          const result = await new EventRegistrations(deps.db).manual(open.id, parsed.value, actor);
          if (result.request) await deps.notify(result.request);
          return { ok: true, id: result.id, registrationNo: result.number, eventRegistration: true };
        } catch (error) {
          if (!(error instanceof EventError)) throw error;
          return { ok: false, error: 'bad_request', message: error.message };
        }
      }

      // Своего чата с ботом у такого участника нет: платформа условная, только чтобы удовлетворить схему.
      // В «кем зарегистрирован» — имя того, кто вошёл (личный вход) или логин общего входа.
      const created = await deps.users.createManual({ ...parsed.value, platform: 'telegram', byAdminId: actor });
      const requestType = mdgRequestType(parsed.value.mdgStatus);
      let requestId: number | null = null;
      if (requestType) {
        const request = await deps.requests.create(created.id, requestType, undefined, 'ui');
        requestId = request.id;
        await deps.notify(request);
      }
      // Без ФИО, телефона и ответов: в журнале только что произошло и с чем связано.
      await deps.audit.write(actor, 'registration.create', 'user', created.id, { registrationNo: created.registration_no, requestId });
      return { ok: true, id: created.id, registrationNo: created.registration_no! };
    },

    /** QR без диплинка: служитель сканирует его при выдаче набора — так же, как карточку из бота. */
    async qr(id: number, no?: number): Promise<Buffer | null> {
      const card = await this.card(id, no);
      return card ? qrPng(`Регистрация №${card.registrationNo}`) : null;
    },

    async card(id: number, no?: number): Promise<RegistrationCardInfo | null> {
      const user = await deps.users.findById(id);
      if (!user) return null;
      if (deps.db) {
        const kits = new EventKits(deps.db);
        const row = no === undefined ? await kits.latest(id) : await kits.find(no);
        if (row && row.id === id) return {
          registrationNo: row.registration_no, fullName: row.full_name, phone: row.phone,
          church: user.church, mdgStatus: user.mdg_status, campaign: eventKitCampaign(row),
        };
      }
      if (!user.registration_no || (no !== undefined && no !== user.registration_no)) return null;
      return {
        registrationNo: user.registration_no,
        fullName: user.full_name,
        phone: user.phone,
        church: user.church,
        mdgStatus: user.mdg_status,
      };
    },
  };
}

export type Registrar = ReturnType<typeof createRegistrar>;
