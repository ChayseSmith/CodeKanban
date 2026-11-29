import { effectiveDueDate } from './dueDate';
import { type Card } from './models/kanban';

export const queryFields = {
  title: 'Title',
  description: 'Description',
  storyPoints: 'Story Points',
  priority: 'Priority',
  userPreference: 'User preference',
  difficultyEstimation: 'Difficulty Estimation',
  adoWorkItem: 'ADO WorkItem',
  smItem: 'SM Item',
  labels: 'Labels',
  dueDate: 'Due date',
  recurring: 'Recurring',
  iteration: 'Iteration',
  tasks: 'Tasks',
  comments: 'Comments',
  parentId: 'Parent ID',
  board: 'Board',
  column: 'Column',
  action: 'Action',
  time: 'Time',
} as const;
export type QueryField = keyof typeof queryFields;
export type QueryRow = { card?: Card; board?: string; column?: string; action?: string; time?: string };
export type QueryRule = {
  field: QueryField;
  operator: 'contains' | 'eq' | 'gte' | 'lte' | 'empty' | 'filled' | 'overdue';
  value: string;
};
export type WorkItemQuery = { search: string; rules: QueryRule[]; sort: QueryField | ''; direction: 'asc' | 'desc' };
export const emptyQuery = (): WorkItemQuery => ({ search: '', rules: [], sort: '', direction: 'asc' });
export const queryFiltersActive = (query: WorkItemQuery) => !!(query.search.trim() || query.rules.length);
export const queryActive = (query: WorkItemQuery) => !!(query.search.trim() || query.rules.length || query.sort);
const numericFields = new Set<QueryField>([
  'storyPoints',
  'priority',
  'userPreference',
  'difficultyEstimation',
  'adoWorkItem',
  'iteration',
]);
export const isNumericField = (field: QueryField) => numericFields.has(field);
export function queryValue(row: QueryRow, field: QueryField): string | number | undefined {
  if (field === 'board' || field === 'column' || field === 'action' || field === 'time') return row[field];
  const card = row.card;
  if (!card) return undefined;
  switch (field) {
    case 'userPreference':
      return card.userPreference ?? 0;
    case 'recurring':
      return card.recurring ? 'Yes' : 'No';
    case 'iteration':
      return card.iteration ?? (card.recurring ? 0 : undefined);
    case 'labels':
      return card.labels.map((label) => label.title).join(' ');
    case 'tasks':
      return card.checkboxes.map((task) => task.title).join(' ');
    case 'comments':
      return card.comments.map((comment) => comment.comment).join(' ');
    case 'dueDate':
      return effectiveDueDate(card)?.toISOString();
    default:
      return card[field] ?? undefined;
  }
}
const empty = (value: unknown) => value === undefined || value === null || value === '';
export function matchesQuery(row: QueryRow, query: WorkItemQuery): boolean {
  const searchable = Object.keys(queryFields)
    .map((field) => queryValue(row, field as QueryField))
    .join(' ')
    .toLowerCase();
  if (
    !query.search
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every((term) => searchable.includes(term))
  )
    return false;
  return query.rules.every(({ field, operator, value }) => {
    const actual = queryValue(row, field);
    if (operator === 'overdue')
      return field === 'dueDate' && !empty(actual) && new Date(String(actual)).getTime() < Date.now();
    if (operator === 'empty') return empty(actual);
    if (operator === 'filled') return !empty(actual);
    if (empty(actual)) return false;
    if ((field === 'dueDate' || field === 'time') && operator !== 'contains') {
      const a = new Date(String(actual)).getTime(),
        b = new Date(value).getTime();
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      if (operator === 'eq') return a === b;
      if (operator === 'gte') return a >= b;
      return a <= b;
    }
    if (isNumericField(field) && operator !== 'contains') {
      if (!value.trim() || !Number.isFinite(Number(value))) return false;
      const a = Number(actual),
        b = Number(value);
      if (operator === 'eq') return a === b;
      if (operator === 'gte') return a >= b;
      if (operator === 'lte') return a <= b;
    }
    const a = String(actual).toLowerCase(),
      b = value.toLowerCase();
    if (operator === 'eq') return a === b;
    if (operator === 'gte') return a >= b;
    if (operator === 'lte') return a <= b;
    return a.includes(b);
  });
}
export function applyQuery<T>(items: T[], row: (item: T) => QueryRow, query: WorkItemQuery): T[] {
  const matches = items.filter((item) => matchesQuery(row(item), query));
  if (!query.sort) return matches;
  const field = query.sort;
  return matches.sort((left, right) => {
    const a = queryValue(row(left), field),
      b = queryValue(row(right), field);
    // Empty values stay last in either direction; equal values retain source order.
    if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1;
    const order =
      field === 'time' || field === 'dueDate'
        ? new Date(String(a)).getTime() - new Date(String(b)).getTime()
        : typeof a === 'number' && typeof b === 'number'
          ? a - b
          : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
    return query.direction === 'asc' ? order : -order;
  });
}
