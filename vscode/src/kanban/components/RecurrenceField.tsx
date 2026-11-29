import * as React from 'react';
import { styled } from 'styled-components';
import { type Card } from '../models/kanban';
const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: var(--text-color);
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
  }
  input {
    width: auto;
  }
  small {
    color: var(--secondary-text-color);
  }
`;
export function RecurrenceField({
  card,
  onChange,
  readOnly = false,
}: {
  card: Pick<Card, 'recurring' | 'iteration'>;
  onChange: (changes: Pick<Card, 'recurring' | 'iteration'>) => void;
  readOnly?: boolean;
}) {
  return (
    <Field>
      <label>
        <input
          type="checkbox"
          checked={card.recurring ?? false}
          disabled={readOnly}
          onChange={(event) => onChange({ recurring: event.target.checked, iteration: card.iteration ?? 0 })}
        />
        Recurring
      </label>
      {(card.recurring || card.iteration !== undefined) && (
        <div>
          Iteration: <output aria-label="Iteration">{card.iteration ?? 0}</output>
        </div>
      )}
      <small>Completing this item in the last column creates its next iteration in the first column.</small>
    </Field>
  );
}
