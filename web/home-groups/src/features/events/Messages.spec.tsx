import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { renderAt, stubFetchWithFixtures } from '../../test/render';
import { EventMessagesPanel } from './Messages';
import { DEMO_EVENTS } from '../../fixtures/events';
afterEach(() => vi.unstubAllGlobals());
test('при выключенных отправках время видно, но отправить и запланировать нельзя', async () => {
  const event = DEMO_EVENTS[0]!;
  const message = { id: 'test', eventId: event.id, programId: event.programId, title: 'Тест', channel: 'max', state: 'draft', status: 'draft', audience: { scope: 'manual', roles: [], groups: [], include: ['u1'], exclude: [] }, content: { text: 'Текст', files: [], subject: '' }, scheduledAt: null };
  stubFetchWithFixtures({
    ['events/messages?event=' + event.id]: () => new Response(JSON.stringify([message])),
    'events/messages/test/files': () => new Response('[]'),
    'events/messages/test/preview': () => new Response(JSON.stringify({ message, total: 1, eligible: 1, recipients: [{ personRef: 'u1', name: 'Тестовый получатель' }], error: 'Отправки мероприятий пока выключены.' })),
  });
  renderAt(<EventMessagesPanel event={event} write files={[]} />);
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Тест · MAX · Черновик' }));
  expect(await screen.findByLabelText('Дата и время (Москва)')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Отправить сейчас' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Запланировать' })).toBeDisabled();
  expect(screen.getByText('Отправки мероприятий пока выключены.')).toBeVisible();
});
