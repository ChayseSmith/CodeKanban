// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reminders } from '../kanban/components/Reminders';
import { countdown, scheduledTime, durationTime } from '../kanban/reminders';
import { type Reminder } from '../kanban/models/kanban';

describe('work-item reminder controls', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 30, 12));
    Object.assign(window, { settings: { reminderSnoozeMinutes: 10 } });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const mount = () => {
    let current: Reminder[] = [];
    const UI = () => {
      const [reminders, setReminders] = React.useState<Reminder[]>([]);
      current = reminders;
      return <Reminders reminders={reminders} onChange={setReminders} />;
    };
    render(<UI />);
    return () => current;
  };
  it('adds a duration reminder, ticks its countdown, snoozes and removes it', async () => {
    const current = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(current()[0].at).toBe(new Date(Date.now() + 30 * 60000).toISOString());
    expect(screen.getByText('30m 0s')).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText('29m 59s')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Snooze reminder 1' }));
    expect(current()[0].at).toBe(new Date(Date.now() + 10 * 60000).toISOString());
    fireEvent.click(screen.getByRole('button', { name: 'Remove reminder 1' }));
    expect(current()).toEqual([]);
  });
  it('adds a local calendar reminder and rejects dates in the past', () => {
    const current = mount();
    fireEvent.change(screen.getByLabelText('Reminder type'), { target: { value: 'scheduled' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-31' } });
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '15:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(current()[0]).toMatchObject({ kind: 'scheduled', at: new Date(2026, 9, 31, 15).toISOString() });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-29' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(screen.getByRole('alert').textContent).toContain('future');
    expect(current()).toHaveLength(1);
  });
  it('supports multiple reminders and configurable snooze duration', () => {
    Object.assign(window, { settings: { reminderSnoozeMinutes: 25 } });
    const current = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(current()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Snooze reminder 1' }));
    expect(current()[0].at).toBe(new Date(Date.now() + 25 * 60000).toISOString());
    expect(current()[1].at).toBe(new Date(Date.now() + 30 * 60000).toISOString());
  });
  it('rejects invalid durations and formats long or overdue countdowns', () => {
    mount();
    fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(countdown(new Date(Date.now() + 90061000).toISOString())).toBe('1d 1h 1m 1s');
    expect(countdown(new Date(Date.now() - 1).toISOString())).toBe('Due now');
    expect(() => durationTime(-1, 60)).toThrow();
    expect(() => scheduledTime('2026-02-31', '15:00')).toThrow();
  });
});
