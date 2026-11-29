import { type Reminder } from './models/kanban';

export function countdown(at: string, now = Date.now()): string {
  const difference = Date.parse(at) - now;
  if (!Number.isFinite(difference)) return 'Invalid reminder date';
  if (difference <= 0) return 'Due now';
  let remaining = Math.ceil(difference / 1000);
  const days = Math.floor(remaining / 86400);
  remaining %= 86400;
  const hours = Math.floor(remaining / 3600);
  remaining %= 3600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return [
    days ? `${days}d` : '',
    hours || days ? `${hours}h` : '',
    minutes || hours || days ? `${minutes}m` : '',
    `${seconds}s`,
  ]
    .filter(Boolean)
    .join(' ');
}

export function durationTime(amount: number, unitSeconds: number, now = Date.now()): string {
  const at = now + amount * unitSeconds * 1000;
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isFinite(at) ||
    at <= now ||
    !Number.isFinite(new Date(at).getTime())
  )
    throw new Error('Enter a positive reminder duration.');
  return new Date(at).toISOString();
}

export function scheduledTime(date: string, time: string, now = Date.now()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('Choose a date and time.');
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  const value = new Date(year, month - 1, day, hours, minutes);
  if (
    value.getFullYear() !== year ||
    value.getMonth() !== month - 1 ||
    value.getDate() !== day ||
    value.getHours() !== hours ||
    value.getMinutes() !== minutes ||
    value.getTime() <= now
  )
    throw new Error('Choose a valid future date and time in your local timezone.');
  return value.toISOString();
}

export function snoozed(reminder: Reminder, minutes: number, now = Date.now()): Reminder {
  return { id: reminder.id, kind: reminder.kind, at: durationTime(minutes, 60, now) };
}
