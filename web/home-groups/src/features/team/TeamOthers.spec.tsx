import type { Me, TeamView } from '@contracts';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../app/App';
import { buildTeam } from '../../fixtures/team';
import { buildOthers } from '../../fixtures/others';
import { buildRequests } from '../../fixtures/build';
import { currentSearch, renderAt, stubFetchWithFixtures } from '../../test/render';
import { json } from '../requests/requestsTestKit';

afterEach(() => vi.unstubAllGlobals());

const withOthers = (otherOpen: number): TeamView => {
  const base = buildTeam();
  return { ...base, totals: { ...base.totals, otherOpen } };
};
const meAs = (role: Me['role']) => () => json({ role });

describe('«Команда»: плитка «Открытые обращения»', () => {
  test('показывает число из сводки рядом с остальными плитками', async () => {
    stubFetchWithFixtures({ team: () => json(withOthers(17)), me: meAs('admin') });
    renderAt(<App />, '/?tab=team');
    const tiles = await screen.findByRole('region', { name: 'Итоги по заявкам' });
    expect(within(tiles).getByText('Открытые обращения').parentElement).toHaveTextContent('17');
    expect(within(tiles).getAllByRole('term')).toHaveLength(4);
  });

  test('плитка открывает единый список всех открытых обращений, карточка сохраняет этот список', async () => {
    const others = buildOthers();
    const open = others.filter((item) => item.state === 'open');
    stubFetchWithFixtures({ team: () => json(withOthers(open.length)), me: meAs('admin'), requests: () => json({ ...buildRequests(), others }) });
    const user = userEvent.setup();
    renderAt(<App />, '/?tab=team');
    const tiles = await screen.findByRole('region', { name: 'Итоги по заявкам' });
    await user.click(within(tiles).getByRole('button', { name: `Открытые обращения: ${open.length}. Открыть список` }));
    const params = currentSearch();
    expect(params.get('tab')).toBe('requests');
    expect(params.get('view')).toBe('open-others');
    expect(params.has('bucket')).toBe(false);
    const list = await screen.findByRole('list', { name: 'Список обращений' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(open.length);
    await user.click(within(list).getAllByRole('listitem')[0]!.querySelector('button')!);
    expect(currentSearch().get('view')).toBe('open-others');
    expect(currentSearch().get('req')).toBe(String(open[0]!.id));
  });

  test('нулевой счётчик открывает пустой список', async () => {
    stubFetchWithFixtures({ team: () => json(withOthers(0)), me: meAs('admin'), requests: () => json({ ...buildRequests(), others: [] }) });
    renderAt(<App />, '/?tab=team');
    const tiles = await screen.findByRole('region', { name: 'Итоги по заявкам' });
    await userEvent.setup().click(within(tiles).getByRole('button', { name: /Открытые обращения: 0/ }));
    expect(await screen.findByText('Ничего не найдено.')).toBeInTheDocument();
  });
});
