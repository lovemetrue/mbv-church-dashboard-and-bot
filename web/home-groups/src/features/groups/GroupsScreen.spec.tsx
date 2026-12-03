import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../app/App';
import { buildGroups } from '../../fixtures/build';
import { posts } from '../../test/calls';
import { currentSearch, renderAt, stubFetchWithFixtures } from '../../test/render';

afterEach(() => vi.unstubAllGlobals());

describe('вкладка «Группы»', () => {
  test('двойной щелчок по строке открывает форму правки группы', async () => {
    stubFetchWithFixtures();
    const user = userEvent.setup();
    renderAt(<App />, '/?tab=groups');
    const table = await screen.findByRole('table');
    const row = within(table).getAllByRole('row').find((r) => r.querySelector('td'))!;
    await user.dblClick(row);
    expect(await screen.findByRole('dialog', { name: /Правка группы/ })).toBeInTheDocument();
  });
  test('двойной щелчок не открывает правку при входе только для чтения', async () => {
    stubFetchWithFixtures({ me: () => new Response(JSON.stringify({ role: 'readonly' }), { status: 200, headers: { 'Content-Type': 'application/json' } }) });
    const user = userEvent.setup();
    renderAt(<App />, '/?tab=groups');
    const table = await screen.findByRole('table');
    const row = within(table).getAllByRole('row').find((r) => r.querySelector('td'))!;
    await user.dblClick(row);
    expect(screen.queryByRole('dialog', { name: /Правка группы/ })).not.toBeInTheDocument();
  });

  test('стоит рядом с «Заявками» и показывает таблицу групп со свёрнутой картой (как в «Заявках»)', async () => {
    const fetchMock = stubFetchWithFixtures();
    const user = userEvent.setup();
    renderAt(<App />);
    await user.click(screen.getByRole('tab', { name: 'Группы' }));
    expect(currentSearch().get('tab')).toBe('groups');
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(3);
    // Карта свёрнута: живой JS API не грузится, а раскрыли — та же карта групп, что на «Сегодня» и в «Заявках».
    const toggle = screen.getByRole('button', { name: 'Карта групп' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Карта групп' })).not.toBeInTheDocument();
    await user.click(toggle);
    await screen.findByRole('region', { name: 'Карта групп' });
    // Раскрытие блока лимит открытий не тратит: живая карта включается только по «Показать карту».
    expect(posts(fetchMock).some((p) => p.path === 'map/loaded')).toBe(false);
  });

  test('карточка группы открывается из вкладки по ссылке rec', async () => {
    stubFetchWithFixtures();
    const g = buildGroups().items[0]!;
    renderAt(<App />, `/?tab=groups&rec=${g.id}`);
    expect(await screen.findByRole('dialog', { name: /Карточка группы/ })).toBeInTheDocument();
  });

  test('значки: у новой группы росток, у группы без людей увядший листочек', async () => {
    stubFetchWithFixtures();
    // Пустая группа в фикстурах отмечена «Не направлять»: явный отбор из адреса заменяет умолчание и показывает её.
    renderAt(<App />, '/?tab=groups&f=' + encodeURIComponent('Статус:ne:Закрыта'));
    await screen.findByRole('table');
    const items = buildGroups().items;
    expect(items.some((g) => g.isNew)).toBe(true);
    expect(items.some((g) => g.empty)).toBe(true);
    expect((await screen.findAllByRole('img', { name: 'Новая группа' })).length).toBeGreaterThan(0);
    expect((await screen.findAllByRole('img', { name: 'Группа не набрала людей' })).length).toBeGreaterThan(0);
  });
});
