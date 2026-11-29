import { type Card } from './models/kanban';

// Older boards may contain both fields; retain both until the user changes the date.
export function effectiveDueDate(card: Pick<Card, 'dueDate' | 'deadline'>): Date | undefined {
  for (const value of [card.deadline, card.dueDate]) {
    if (value) {
      const date = new Date(value);
      if (Number.isFinite(date.getTime())) return date;
    }
  }
  return undefined;
}
