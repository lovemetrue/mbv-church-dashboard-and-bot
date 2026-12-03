import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { AgeRangeField } from './AgeRangeField';

describe('шкала возраста группы', () => {
  test('бегунки выбирают отметки без промежутков и включают обе границы', () => {
    const change = vi.fn();
    render(<AgeRangeField value="21-55" onChange={change} />);
    expect(screen.getByRole('slider', { name: 'Возраст от' })).toHaveAttribute('aria-valuetext', '21');
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('slider', { name: 'Возраст от' }), { target: { value: '4' } });
    expect(change).toHaveBeenLastCalledWith('30-55');
    fireEvent.change(screen.getByRole('slider', { name: 'Возраст до' }), { target: { value: '12' } });
    expect(change).toHaveBeenLastCalledWith('30+');
    expect(screen.getByRole('slider', { name: 'Возраст до' })).toHaveAttribute('aria-valuetext', 'без верхней границы');
    expect(screen.getAllByText('∞')).toHaveLength(2);
  });
  test('нестандартное сохранённое значение не меняется при открытии', () => {
    const change = vi.fn();
    render(<AgeRangeField value="12-17" onChange={change} />);
    expect(screen.getByText(/Сохранённый возраст: 12-17/)).toBeInTheDocument();
    expect(change).not.toHaveBeenCalled();
  });
});
