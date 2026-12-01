import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../app/App';
import { buildGroups } from '../../fixtures/build';
import { posts } from '../../test/calls';
import { currentSearch, renderAt, stubFetchWithFixtures } from '../../test/render';

afterEach(() => vi.unstubAllGlobals());

describe('вкладка «Группы»', () => {
  test('стоит рядом с «Заявками» и показывает таблицу групп с картой над ней, развёрнутой по умолчанию', async () => {
    const fetchMock = stubFetchWithFixtures();
    const user = userEvent.setup();
    renderAt(<App />);
    await user.click(screen.getByRole('tab', { name: 'Группы' }));
    expect(currentSearch().get('tab')).toBe('groups');
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(3);
    // Карта над таблицей и развёрнута сразу; живой JS API при этом не грузится (снимок/кнопка «Показать карту»).
    const toggle = screen.getByRole('button', { name: 'Карта групп' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('region', { name: 'Карта групп' })).toBeInTheDocument();
    expect(table.compareDocumentPosition(screen.getByRole('region', { name: 'Карта групп' })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    // Развёрнутый блок лимит открытий не тратит: живая карта включается только по «Показать карту».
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
