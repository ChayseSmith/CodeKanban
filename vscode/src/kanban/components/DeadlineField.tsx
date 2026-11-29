import * as React from 'react';
import { styled } from 'styled-components';
import { Input } from './shared/Input';
const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: var(--text-color);
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-weight: 600;
  }
  input {
    width: 100%;
    box-sizing: border-box;
  }
  small {
    color: var(--secondary-text-color);
  }
  button {
    align-self: flex-start;
    padding: 6px 12px;
    color: var(--text-color);
    background: var(--card-background-color);
    border: 1px solid var(--form-border-color);
    border-radius: var(--border-radius);
    cursor: pointer;
  }
`;
export function localDeadline(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
export function DeadlineField({
  value,
  onChange,
  readOnly = false,
}: {
  value?: string;
  onChange: (value: string | undefined) => void;
  readOnly?: boolean;
}) {
  const [draft, setDraft] = React.useState(() => localDeadline(value));
  React.useEffect(() => setDraft(localDeadline(value)), [value]);
  return (
    <Field>
      <label>
        Due date
        <Input
          type="datetime-local"
          step="1"
          value={draft}
          disabled={readOnly}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            if (!text) onChange(undefined);
            else {
              const date = new Date(text);
              if (Number.isFinite(date.getTime())) onChange(date.toISOString());
            }
          }}
        />
      </label>
      <small>{Intl.DateTimeFormat().resolvedOptions().timeZone} (local time)</small>
      {!readOnly && (
        <button
          type="button"
          disabled={!value && !draft}
          onClick={() => {
            setDraft('');
            onChange(undefined);
          }}
        >
          Clear due date
        </button>
      )}
    </Field>
  );
}
export function DeadlineSummary({ value }: { value?: string }) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return null;
  return (
    <span>
      Due date: <time dateTime={value}>{new Date(value).toLocaleString()}</time>
    </span>
  );
}
