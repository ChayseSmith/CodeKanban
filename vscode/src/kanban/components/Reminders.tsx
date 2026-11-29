import * as React from 'react';
import { MdAlarm, MdAdd } from 'react-icons/md';
import { styled } from 'styled-components';
import { Input } from './shared/Input';
import { type Reminder } from '../models/kanban';
import { countdown, durationTime, scheduledTime, snoozed } from '../reminders';
import { uuid } from '../utils';

const Section = styled.section`
  color: var(--text-color);
  font-family: var(--font-family);

  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 12px;
    font-size: 1rem;
    font-weight: 600;
    line-height: 1.5rem;
  }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px 14px;
    border: 1px solid var(--form-border-color);
    border-radius: var(--border-radius);
    background: var(--button-color);
    color: var(--text-color);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 20px;
    cursor: pointer;
    transition: border-color 120ms ease-in-out;
  }

  button:hover {
    border-color: var(--primary-color);
  }

  button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  small {
    color: var(--secondary-text-color);
    font-size: 0.75rem;
  }
`;

const ReminderRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 10px 12px;
  margin-bottom: 8px;
  border: 1px solid var(--form-border-color);
  border-radius: var(--border-radius);
  background: var(--card-background-color, var(--secondary-background-color));
  font-size: 0.875rem;

  .reminder-details {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .reminder-countdown {
    display: block;
    margin-top: 4px;
    color: var(--secondary-text-color);
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
  }
`;

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;

const Editor = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  margin-top: 12px;

  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
    color: var(--secondary-text-color);
    font-size: 0.8rem;
  }

  input,
  select {
    box-sizing: border-box;
    max-width: 100%;
    min-height: 35px;
  }

  small {
    flex-basis: 100%;
  }
`;

const Select = styled(Input).attrs({ as: 'select' })``;

const ErrorMessage = styled.div`
  margin-top: 10px;
  color: var(--danger-color);
  font-size: 0.875rem;
`;

export function ReminderCountdown({ reminder }: { reminder: Reminder }) {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span title={new Date(reminder.at).toLocaleString()}>
      {reminder.notifiedAt ? 'Notified' : countdown(reminder.at, now)}
    </span>
  );
}

export function ReminderSummary({ reminders }: { reminders?: Reminder[] }) {
  return (
    <>
      {reminders
        ?.filter((reminder) => !reminder.notifiedAt)
        .map((reminder) => (
          <div key={reminder.id} style={{ fontSize: '0.8rem', color: 'var(--secondary-text-color)' }}>
            Reminder: <ReminderCountdown reminder={reminder} />
          </div>
        ))}
    </>
  );
}

export function Reminders({
  reminders = [],
  onChange,
  readOnly = false,
}: {
  reminders?: Reminder[];
  onChange: (reminders: Reminder[]) => void;
  readOnly?: boolean;
}) {
  const [kind, setKind] = React.useState<'duration' | 'scheduled'>('duration');
  const [amount, setAmount] = React.useState('30');
  const [unit, setUnit] = React.useState(60);
  const [date, setDate] = React.useState('');
  const [time, setTime] = React.useState('09:00');
  const [error, setError] = React.useState('');
  const configured = (window as unknown as { settings?: { reminderSnoozeMinutes?: number } }).settings
    ?.reminderSnoozeMinutes;
  const snoozeMinutes = configured && configured > 0 ? configured : 10;
  const add = () => {
    try {
      const at = kind === 'duration' ? durationTime(Number(amount), unit) : scheduledTime(date, time);
      onChange([...reminders, { id: uuid(), kind, at }]);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <Section aria-label="Reminders">
      <h3>
        <MdAlarm aria-hidden />
        Reminders
      </h3>
      {reminders.map((reminder, index) => (
        <ReminderRow key={reminder.id}>
          <span className="reminder-details">
            {reminder.kind === 'duration' ? 'In' : 'At'}: {new Date(reminder.at).toLocaleString()}
            <span className="reminder-countdown">
              <ReminderCountdown reminder={reminder} />
            </span>
          </span>
          {readOnly ? (
            <small> (paused while archived)</small>
          ) : (
            <Actions>
              <button
                type="button"
                aria-label={`Snooze reminder ${index + 1}`}
                onClick={() =>
                  onChange(reminders.map((item) => (item.id === reminder.id ? snoozed(item, snoozeMinutes) : item)))
                }
              >
                Snooze {snoozeMinutes} min
              </button>
              <button
                type="button"
                aria-label={`Remove reminder ${index + 1}`}
                onClick={() => onChange(reminders.filter((item) => item.id !== reminder.id))}
              >
                Remove
              </button>
            </Actions>
          )}
        </ReminderRow>
      ))}
      {!readOnly && (
        <Editor>
          <label>
            Reminder type{' '}
            <Select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
              <option value="duration">Remind me in</option>
              <option value="scheduled">Remind me at</option>
            </Select>
          </label>
          {kind === 'duration' ? (
            <>
              <label>
                Duration{' '}
                <Input
                  type="number"
                  min="1"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  style={{ width: 70 }}
                />
              </label>
              <label>
                Units{' '}
                <Select value={unit} onChange={(event) => setUnit(Number(event.target.value))}>
                  <option value={1}>seconds</option>
                  <option value={60}>minutes</option>
                  <option value={3600}>hours</option>
                  <option value={86400}>days</option>
                </Select>
              </label>
            </>
          ) : (
            <>
              <label>
                Date <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              </label>
              <label>
                Time <Input type="time" value={time} onChange={(event) => setTime(event.target.value)} />
              </label>
              <small>{Intl.DateTimeFormat().resolvedOptions().timeZone} (local time)</small>
            </>
          )}
          <button type="button" onClick={add}>
            <MdAdd aria-hidden />
            Add reminder
          </button>
        </Editor>
      )}
      {error && <ErrorMessage role="alert">{error}</ErrorMessage>}
    </Section>
  );
}
