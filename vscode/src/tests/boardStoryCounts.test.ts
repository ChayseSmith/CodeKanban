import { expect, it } from 'vitest';
import { boardStoryCounts } from '../boardNavigation';

it('shows column counts in order with their total', () => {
  expect(boardStoryCounts([3, 4])).toBe('3/4 of 7');
  expect(boardStoryCounts([1, 2, 4])).toBe('1/2/4 of 7');
  expect(boardStoryCounts([0, 2, 0])).toBe('0/2/0 of 2');
  expect(boardStoryCounts([])).toBe('0 of 0');
  expect(boardStoryCounts(undefined)).toBeUndefined();
});
