import { describe, expect, test } from 'vitest';
import { ageBounds, displayAge } from './AgeRangeField';

describe('отображение возраста группы', () => {
  test('соседние пятилетки показывает единым диапазоном, включая 65+', () => {
    expect(displayAge('21-25, 26-30, 31-35')).toBe('21–35');
    expect(displayAge('46-50, 51-55, 56-60, 61-64, 65+')).toBe('46+');
    expect(displayAge('45-65')).toBe('45–65');
  });
  test('не скрывает пробелы и незнакомые значения', () => {
    expect(ageBounds('21-25, 41-45')).toBeNull();
    expect(displayAge('21-25, 41-45')).toBe('21-25, 41-45');
    expect(displayAge('любой')).toBe('любой');
  });
});
