import { describe, expect, it } from 'vitest';
import { newCard } from '../kanban/models/kanban';
import { applyQuery, emptyQuery, matchesQuery, type QueryField, type QueryRule } from '../kanban/workItemQuery';
const card = {
  ...newCard('one', 'todo'),
  title: 'Deploy service',
  description: 'Check readiness',
  storyPoints: 12,
  priority: -3,
  difficultyEstimation: 0,
  adoWorkItem: 123671,
  smItem: 'RITM123',
  labels: [{ id: 'ops', title: 'Operations', color: '#61bd4f' as const }],
  checkboxes: [{ id: 'task', title: 'Review configuration', checked: false }],
  comments: [{ id: 'comment', comment: 'Owner confirmed' }],
};
const row = { card, board: 'Platform', column: 'Doing' };
const filter = (field: QueryField, operator: QueryRule['operator'], value = '') => ({
  ...emptyQuery(),
  rules: [{ field, operator, value }],
});
it.each(['12', '-3', '0', '123671', 'RITM123', 'Operations', 'configuration', 'confirmed', 'Platform', 'Doing'])(
  'searches field value %s',
  (search) => {
    expect(matchesQuery(row, { ...emptyQuery(), search })).toBe(true);
  }
);
it('combines case-insensitive search terms and multiple exact/range field filters', () => {
  const query = {
    ...emptyQuery(),
    search: 'DEPLOY platform',
    rules: [
      { field: 'storyPoints', operator: 'gte', value: '10' },
      { field: 'priority', operator: 'lte', value: '-2' },
      { field: 'difficultyEstimation', operator: 'eq', value: '0' },
    ],
  } as const;
  expect(matchesQuery(row, { ...query, rules: [...query.rules] })).toBe(true);
  expect(
    matchesQuery(row, { ...query, rules: [...query.rules, { field: 'smItem', operator: 'eq', value: 'other' }] })
  ).toBe(false);
});
it('distinguishes empty from zero and rejects invalid numeric comparisons', () => {
  expect(matchesQuery(row, filter('difficultyEstimation', 'filled'))).toBe(true);
  expect(matchesQuery(row, filter('difficultyEstimation', 'empty'))).toBe(false);
  expect(
    matchesQuery({ card: { ...card, difficultyEstimation: undefined } }, filter('difficultyEstimation', 'empty'))
  ).toBe(true);
  expect(matchesQuery({ card: undefined }, filter('priority', 'gte', '-4'))).toBe(false);
  expect(matchesQuery(row, filter('priority', 'eq', ''))).toBe(false);
  expect(matchesQuery(row, filter('priority', 'gte', 'NaN'))).toBe(false);
});
it('sorts numerically, keeps empty values last in either direction, and leaves source order unchanged', () => {
  const cards = [undefined, 10, 2, -4, 0, 2].map((priority, i) => ({ ...card, id: String(i), priority }));
  const query = { ...emptyQuery(), sort: 'priority' as const };
  expect(applyQuery(cards, (card) => ({ card }), query).map((card) => card.priority)).toEqual([
    -4,
    0,
    2,
    2,
    10,
    undefined,
  ]);
  expect(applyQuery(cards, (card) => ({ card }), { ...query, direction: 'desc' }).map((card) => card.priority)).toEqual(
    [10, 2, 2, 0, -4, undefined]
  );
  expect(cards.map((card) => card.priority)).toEqual([undefined, 10, 2, -4, 0, 2]);
  expect(
    applyQuery(cards, (card) => ({ card }), query)
      .filter((card) => card.priority === 2)
      .map((card) => card.id)
  ).toEqual(['2', '5']);
});
it('compares date fields as instants and handles board-only audit rows', () => {
  const audit = { ...row, action: 'Priority changed', time: '2026-11-16T19:00:00Z' };
  expect(matchesQuery(audit, filter('time', 'eq', '2026-11-16T12:00:00-07:00'))).toBe(true);
  expect(matchesQuery(audit, filter('time', 'gte', 'invalid'))).toBe(false);
  expect(
    matchesQuery({ board: 'Platform', action: 'Column added' }, { ...emptyQuery(), search: 'Platform added' })
  ).toBe(true);
});
