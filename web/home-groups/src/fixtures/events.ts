import type { CampaignSummary, CalendarEvent } from '../../../../src/home-groups/events/contracts';
import { addEventDays, moscowDate } from '../../../../src/home-groups/events/contracts';
const today = moscowDate();
export const DEMO_CAMPAIGN: CampaignSummary = {
  id: '11111111-1111-4111-8111-111111111111', title: '40 дней молитвы', description: 'Вместе открываем новые группы и помогаем людям найти свою общину.',
  startDate: addEventDays(today, -38), endDate: addEventDays(today, 1), durationDays: 40,
  registrationOpen: addEventDays(today, -65), registrationClose: addEventDays(today, -2),
  archived: false, version: 1, registered: 987, kitsIssued: 781, placed: 277, newGroups: 12,
};
export const DEMO_EVENTS: CalendarEvent[] = Array.from({ length: 40 }, (_, i) => ({
  id: `22222222-2222-4222-8222-${String(i+1).padStart(12, '0')}`, programId: DEMO_CAMPAIGN.id,
  date: addEventDays(DEMO_CAMPAIGN.startDate, i), day: i + 1, title: i === 38 ? 'Благодарность и поддержка друг друга' : '',
  description: i === 38 ? 'Материалы для ведущих: обсудите с группой, за что вы благодарны в этом году.' : '',
  location: '', linkUrl: '', linkLabel: '', startsAt: null, endsAt: null, version: 1, archived: false,
}));
DEMO_EVENTS.push({ ...DEMO_EVENTS[38]!, id: '33333333-3333-4333-8333-333333333333', title: 'Общий молитвенный вечер',
  day: null, location: 'Большой зал', startsAt: '19:00', endsAt: '20:30', description: 'Приглашаем служителей и участников групп на совместную молитву.' });
export function eventsFixture(path: string): unknown {
  const url = new URL(path, 'http://fixtures/');
  const route = url.pathname.replace(/^events\//, '').replace(/^\/events\//, '');
  if (route === 'campaigns') return url.searchParams.has('archive') ? [] : [DEMO_CAMPAIGN];
  if (route === 'campaigns/legacy') return { current: false };
  if (route === 'campaigns/preview') return { current: { id: DEMO_CAMPAIGN.id, title: DEMO_CAMPAIGN.title, version: 1, cancelling: 0 } };
  if (route.endsWith('/breakdown')) return { channels: [{label:'max',count:598},{label:'telegram',count:389}], answers: [{label:'join',count:323},{label:'member',count:512},{label:'leader',count:86}] };
  if (route.endsWith('/template-defaults')) return {};
  if (route.startsWith('campaigns/')) return DEMO_CAMPAIGN;
  if (route === 'calendar') return DEMO_EVENTS.filter((e) => e.date.startsWith(url.searchParams.get('month') ?? '') && (!url.searchParams.get('campaign') || e.programId === url.searchParams.get('campaign')));
  if (route.endsWith('/files')) return [];
  if (route.startsWith('calendar/')) return DEMO_EVENTS.find((e) => e.id === route.split('/')[1]);
  if (route === 'messages' || route === 'templates' || route === 'recipients') return [];
  throw new Error('Неизвестный демонстрационный маршрут мероприятий: ' + path);
}
