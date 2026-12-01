import { describe, expect, test } from 'vitest';
import { validGroupAge } from '../src/home-groups/groupAge.js';

describe('единый возрастной диапазон группы', () => {
  test('разрешает включительные границы и возраст без верхней границы', () => {
    for (const age of ['', '45-65', '45+', '45-45']) expect(validGroupAge(age), age).toBe(true);
  });
  test('не принимает разрывы, обратные границы и неверные значения', () => {
    for (const age of ['21-25, 41-45', '65-45', '121+', 'abc']) expect(validGroupAge(age), age).toBe(false);
  });
});
