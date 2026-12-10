import type { ScheduleOptions } from '../../broadcast/schedule.js';
import { currentLegacyPreview, connectCurrentLegacy } from './legacy.js';
import type { Pool } from 'pg';
import type { IncomingMessage } from 'node:http';
import { logger } from '../../logger.js';
import { EventFiles } from './files.js';
import { EventMessages, eventMessagingOptions, readEventMessage } from './messages.js';
import { linkEventIdentity } from './identity.js';
import { EventTemplates } from './templates.js';
import { managedCampaigns } from './registrations.js';
import { EventCalendar, eventId } from './calendar.js';
import { eventRights, moscowDate } from './contracts.js';
import { EventError, EventPrograms } from './programs.js';

type Rights = ReturnType<typeof eventRights>;

export function createEventsApi(db: Pool, options: ReturnType<typeof eventMessagingOptions> = eventMessagingOptions({}, false, false), legacy?: { schedule: ScheduleOptions; title: string }) {
  const files = new EventFiles(db, options.storage);
  const messages = new EventMessages(db, options);
  const templates = new EventTemplates(db);
  const programs = new EventPrograms(db);
  const calendar = new EventCalendar(db);
  const dispatch = async (url: URL, method: string, rights: Rights, body: unknown, actor: string, upload?: IncomingMessage) => {
    const path = url.pathname.slice('/api/v1/events/'.length);
    const [scope, id, action, ...extra] = path.split('/');
    const read = method === 'GET';
    if (!rights.calendar || (!read && !rights.write) || (scope === 'campaigns' && !rights.campaign)) {
      throw new EventError(403, 'Этот раздел недоступен для вашей роли.');
    }
    if (method !== 'GET' && method !== 'POST') throw new EventError(404, 'Раздел недоступен.');
    if (scope === 'calendar' && id && action === 'files') {
      const key = eventId(id);
      if (extra.length === 0 && read) return files.list(key, rights.campaign);
      if (extra.length === 0 && upload) return files.upload(key, url.searchParams.get('name') ?? '', upload, actor);
      if (extra.length === 1 && read) return { download: await files.open(key, eventId(extra[0]), rights.campaign) };
      if (extra.length === 2 && !read && extra[1] === 'detach') return files.detach(key, eventId(extra[0]));
      throw new EventError(404, 'Файл недоступен.');
    }
    if (scope === 'messages' || scope === 'recipients' || scope === 'templates') {
      if (!rights.campaign) throw new EventError(403, 'Этот раздел недоступен для вашей роли.');
      if (scope === 'templates') {
        if (!rights.write) throw new EventError(403, 'Настройки шаблонов доступны полному входу.');
        const program = url.searchParams.get('campaign');
        if (read && !id) return templates.list(program ? eventId(program) : null);
        if (!read && id === 'create' && !action) return templates.save(body);
        if (!read && id && action === 'save') return templates.save(body, eventId(id));
      }
      if (scope === 'recipients') {
        if (read && !id && !action) return messages.people(url.searchParams.get('search') ?? '');
        if (!read && id === 'link' && !action) return linkEventIdentity(db, body, actor);
        if (!read && id && action === 'email') return messages.email(id, body, actor);
      }
      if (scope === 'messages') {
        const offset = Number(url.searchParams.get('offset') ?? 0);
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw new EventError(400, 'Не удалось прочитать страницу.');
        if (read && !id) {
          const event = url.searchParams.get('event');
          const program = url.searchParams.get('campaign');
          return messages.list({ event: event ? eventId(event) : undefined, program: program ? eventId(program) : undefined,
            status: url.searchParams.get('status') ?? undefined, offset });
        }
        if (!read && id === 'batch' && !action) return messages.batch(body);
        if (!read && id === 'create' && action) return messages.save(eventId(action), null, body);
        if (id) {
          const message = eventId(id);
          if (!action && read) return readEventMessage(db, message);
          if (action === 'files' && read && extra.length === 0) return files.messageFiles(message);
          if (action === 'files' && read && extra.length === 1) return { download: await files.messageFile(message, eventId(extra[0])) };
          if (action === 'files' && upload && extra.length === 0) return files.upload(message, url.searchParams.get('name') ?? '', upload, actor, true);
          if (action === 'preview' && read) return messages.preview(message);
          if (action === 'journal' && read) return messages.journal(message, offset);
          if (action === 'save' && !read) {
            const row = await readEventMessage(db, message);
            return messages.save(row.eventId, message, body);
          }
          if (action === 'schedule' && !read) return messages.schedule(message, body);
          if (action === 'send' && !read) return messages.schedule(message, body, true);
          if (action === 'cancel' && !read) return messages.queueAction(message, body, false);
          if (action === 'retry' && !read) return messages.queueAction(message, body, true);
          if (action === 'resolve' && !read) return messages.resolveUnknown(message, body);
        }
      }
      throw new EventError(404, 'Раздел недоступен.');
    }
    if (extra.length) throw new EventError(404, 'Раздел недоступен.');
    if (scope === 'calendar' && !id && read) {
      const program = url.searchParams.get('campaign');
      if (program && !rights.campaign) throw new EventError(403, 'Этот раздел недоступен для вашей роли.');
      return calendar.month(url.searchParams.get('month') ?? moscowDate().slice(0, 7), rights.campaign, program ? eventId(program) : null);
    }
    if (scope === 'calendar' && id === 'create' && !action && !read) return calendar.save(null, body);
    if (scope === 'calendar' && id) {
      const key = eventId(id);
      if (read && !action) return calendar.get(key, rights.campaign);
      if (!read && action === 'save') return calendar.save(key, body);
      if (!read && action === 'delete') return calendar.remove(key, body);
    }
    if (scope === 'campaigns' && id === 'legacy' && action) {
      if (!rights.write || !legacy) throw new EventError(403, 'Перенос доступен администратору при настроенном расписании.');
      if (action === 'preview' && read) return currentLegacyPreview(db, legacy.schedule, legacy.title);
      if (action === 'connect' && !read) {
        const linked = await connectCurrentLegacy(db, legacy.schedule, body);
        return programs.get(linked.id);
      }
    }
    if (scope === 'campaigns' && !action) {
      if (!id && read) {
        const offset = Number(url.searchParams.get('offset') ?? 0);
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw new EventError(400, 'Не удалось прочитать страницу архива.');
        return programs.list(url.searchParams.get('archive') === '1', offset);
      }
      if (id === 'legacy' && read) return { current: !await managedCampaigns(db) };
      if (id === 'preview' && read && rights.write) return programs.preview();
      if (id === 'create' && !read) {
        if (!await managedCampaigns(db)) {
          const existing = await db.query('SELECT 1 FROM users WHERE registration_no IS NOT NULL AND registered_at IS NOT NULL LIMIT 1');
          if (existing.rowCount) throw new EventError(409, 'Сначала подключите действующую кампанию: её регистрации и выдачи должны сохраниться в архиве.');
        }
        return programs.create(body);
      }
      if (id && read && id !== 'preview') return programs.get(eventId(id));
    }
    if (scope === 'campaigns' && id && action === 'breakdown' && read) return programs.breakdown(eventId(id));
    if (scope === 'campaigns' && id && rights.write) {
      if (action === 'template-defaults' && read) {
        const program = await programs.get(eventId(id));
        return templates.defaults(program.id);
      }
      if (action === 'apply-templates' && !read) return templates.apply(eventId(id), body);
      if (action === 'change-preview' && !read) return programs.changePreview(eventId(id), body);
      if (action === 'change' && !read) return programs.change(eventId(id), body);
      if (action === 'delete-preview' && read) return programs.deletePreview(eventId(id));
      if (action === 'delete' && !read) return programs.remove(eventId(id), body);
    }
    throw new EventError(404, 'Раздел недоступен.');
  };
  return async (...args: Parameters<typeof dispatch>) => {
    const result = await dispatch(...args);
    const [url, method, , , actor] = args;
    if (method === 'POST' && !url.pathname.endsWith('/change-preview')) {
      const [, scope, id, action] = url.pathname.slice('/api/v1/events'.length).split('/');
      const object = result && typeof result === 'object' && 'id' in result && typeof result.id === 'string' ? result.id : id;
      try {
        await db.query(
          "INSERT INTO audit_log (actor,service,action,entity_type,after) VALUES ($1,'домашние группы',$2,'event',$3)",
          [actor, 'events.' + scope + '.' + (action ?? id ?? 'change'), JSON.stringify({ id: object })],
        );
      } catch { logger.error('изменение мероприятия сохранено без записи журнала'); }
    }
    return result;
  };
}

export type EventsApi = ReturnType<typeof createEventsApi>;
