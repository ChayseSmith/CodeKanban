import { AzureDevopsIcon } from './AzureDevopsIcon';
import { vscode } from '../../vscode';
import * as React from 'react';
import { styled } from 'styled-components';
import { type Card } from '../models/kanban';
import { Input } from './shared/Input';

const Fields = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  label {
    display: flex;
    flex: 1 1 180px;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    font-size: 0.875rem;
    color: var(--text-color);
  }
  .ado-field {
    display: flex;
    flex: 1 1 260px;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .ado-field label {
    flex: initial;
  }
  .ado-row {
    display: flex;
    gap: 6px;
    align-items: stretch;
  }
  .ado-row input {
    flex: 1;
    min-width: 0;
    width: 0;
  }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    color: var(--text-color);
    background: var(--card-background-color);
    border: 1px solid var(--form-border-color);
    border-radius: var(--border-radius);
    padding: 4px 8px;
    cursor: pointer;
    font: inherit;
    font-size: 0.75rem;
  }
  button:hover {
    border-color: var(--primary-color);
  }
  small {
    color: var(--secondary-text-color);
  }
`;

export function WorkItemFields({
  card,
  onChange,
}: {
  card: Pick<Card, 'adoWorkItem' | 'smItem' | 'storyPoints' | 'priority' | 'difficultyEstimation'> &
    Partial<Pick<Card, 'id' | 'listId' | 'userPreference'>>;
  onChange: (
    changes: Pick<Card, 'adoWorkItem' | 'smItem' | 'storyPoints' | 'priority' | 'difficultyEstimation'>
  ) => void;
}) {
  return (
    <Fields>
      <label>
        User preference
        <Input aria-label="User preference" type="number" readOnly value={card.userPreference ?? 0} />
      </label>
      <NumericField
        label="Story Points"
        value={card.storyPoints}
        min={2}
        onChange={(storyPoints) => onChange({ storyPoints })}
      />
      <NumericField label="Priority" value={card.priority} onChange={(priority) => onChange({ priority })} />
      <NumericField
        label="Difficulty Estimation"
        value={card.difficultyEstimation}
        defaultValue={null}
        onChange={(difficultyEstimation) => onChange({ difficultyEstimation })}
      />
    </Fields>
  );
}


export function WorkItemRelationalFields({
  card,
  onChange,
}: {
  card: Partial<Pick<Card, 'id' | 'listId' | 'adoWorkItem' | 'smItem'>>;
  onChange: (changes: Pick<Card, 'adoWorkItem' | 'smItem'>) => void;
}) {
  const [error, setError] = React.useState('');
  const adoFieldId = React.useId();
  return (
    <Fields>
      <div className="ado-field">
        <label htmlFor={adoFieldId}>ADO WorkItem</label>
        <div className="ado-row">
          <Input
            id={adoFieldId}
            type="number"
            min="1"
            step="1"
            placeholder="Optional"
            defaultValue={card.adoWorkItem ?? ''}
            key={String(card.adoWorkItem)}
            onBlur={(event) => {
              const text = event.target.value;
              const value = Number(text);
              if (text && (!Number.isSafeInteger(value) || value <= 0)) {
                setError('Enter a positive whole work item number.');
                return;
              }
              setError('');
              onChange({ adoWorkItem: text ? value : undefined });
            }}
          />
          <button
            type="button"
            aria-label="New ADO User Story"
            title="Open the configured new ADO User Story page"
            onClick={(event) => {
              event.stopPropagation();
              vscode.postMessage({ type: 'new-ado-user-story', cardId: card.id, listId: card.listId });
            }}
          >
            <AzureDevopsIcon />
          </button>
        </div>
        {error && <small role="alert">{error}</small>}
      </div>
      <label>
        SM Item{' '}
        <Input
          type="text"
          placeholder="Optional"
          defaultValue={card.smItem ?? ''}
          key={card.smItem ?? ''}
          onBlur={(event) => onChange({ smItem: event.target.value || undefined })}
        />
      </label>
    </Fields>
  );
}

function NumericField({
  label,
  value,
  min,
  defaultValue = 2,
  onChange,
}: {
  label: string;
  value: number | undefined;
  min?: number;
  defaultValue?: number | null;
  onChange: (value: number | undefined) => void;
}) {
  const [text, setText] = React.useState(String(value ?? defaultValue ?? ''));
  React.useEffect(
    () => setText((current) => (value === undefined && current === '' ? '' : String(value ?? defaultValue ?? ''))),
    [value, defaultValue]
  );
  return (
    <label>
      {label}
      <Input
        type="number"
        step="1"
        min={min}
        value={text}
        title={
          defaultValue === null
            ? 'Right-click to clear. Empty values are hidden on the card.'
            : 'Right-click to reset to 2. Clear to hide on the card.'
        }
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          if (next === '') {
            onChange(undefined);
          } else {
            const number = Number(next);
            if (Number.isFinite(number) && (min === undefined || number >= min)) onChange(number);
          }
        }}
        onBlur={(event) => {
          const next = event.target.value;
          if (!next) return;
          const number = Number(next);
          if (!Number.isFinite(number)) {
            setText(String(value ?? defaultValue ?? ''));
            return;
          }
          const normalized = min === undefined ? number : Math.max(min, number);
          setText(String(normalized));
          onChange(normalized);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setText(String(defaultValue ?? ''));
          onChange(defaultValue ?? undefined);
        }}
      />
    </label>
  );
}
