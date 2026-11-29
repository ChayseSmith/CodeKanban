import * as React from 'react';
import { createPortal } from 'react-dom';
import { styled } from 'styled-components';
import { type Card } from '../models/kanban';
import { canParent, canConvertWorkItemToTask } from '../models/parent';
import { selectors, kanbanActions } from '../store';
import { useSourceBoard } from '../store';

export const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--text-color);
  select {
    width: 100%;
    padding: 6px;
    color: var(--text-color);
    background: var(--primary-background-color);
    border: 1px solid var(--form-border-color);
  }
`;
export const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.4);
`;
export const Dialog = styled.div`
  padding: 16px;
  width: 360px;
  max-width: calc(100vw - 48px);
  background: var(--primary-background-color);
  color: var(--text-color);
  border: 1px solid var(--form-border-color);
  border-radius: var(--border-radius);
  button {
    margin-top: 12px;
    padding: 6px 12px;
  }
`;

export function ParentField({ card, disabled = false }: { card: Card; disabled?: boolean }) {
  const lists = selectors.useLists();
  const setParent = kanbanActions.useSetParent();
  const choices = lists.flatMap((list) =>
    list.cards
      .filter((candidate) => canParent(lists, card.id, candidate.id))
      .map((candidate) => ({ card: candidate, column: list.title, color: list.color }))
  );
  return (
    <Field>
      Parent
      <select
        aria-label="Parent work item"
        value={card.parentId ?? ''}
        style={{ color: choices.find((choice) => choice.card.id === card.parentId)?.color ?? 'var(--text-color)' }}
        disabled={disabled}
        onChange={(event) => setParent(card.id, event.target.value || undefined)}
      >
        <option value="" style={{ color: 'var(--text-color)' }}>
          No parent
        </option>
        {!!card.parentId && !choices.some((choice) => choice.card.id === card.parentId) && (
          <option value={card.parentId} style={{ color: 'var(--text-color)' }}>
            Unavailable parent (archived or removed)
          </option>
        )}
        {choices.map((choice) => (
          <option key={choice.card.id} value={choice.card.id} style={{ color: choice.color ?? 'var(--text-color)' }}>
            {choice.card.title} / {choice.column}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function useParentPicker(card: Card) {
  const [open, setOpen] = React.useState(false);
  const dialog = React.useRef<HTMLDivElement>(null);
  const origin = React.useRef<HTMLElement>();
  React.useEffect(() => {
    if (!open) return;
    origin.current = document.activeElement as HTMLElement;
    dialog.current?.querySelector('select')?.focus();
    return () => origin.current?.focus();
  }, [open]);
  const lists = selectors.useLists();
  const current = lists.flatMap((list) => list.cards).find((item) => item.id === card.id);
  const close = () => setOpen(false);
  const picker =
    open &&
    current &&
    createPortal(
      <Overlay
        onClick={(event) => {
          event.stopPropagation();
          close();
        }}
      >
        <Dialog
          ref={dialog}
          role="dialog"
          aria-modal="true"
          aria-label={`Parent for ${card.title}`}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') close();
            if (event.key === 'Tab') {
              const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('select, button') ?? [])];
              const index = controls.indexOf(document.activeElement as HTMLElement);
              event.preventDefault();
              controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
            }
          }}
        >
          <ParentField card={current} />
          <button type="button" onClick={close}>
            Done
          </button>
        </Dialog>
      </Overlay>,
      document.body
    );
  return { onParent: () => setOpen(true), picker };
}

export function WorkItemParent({ card }: { card: Card }) {
  const source = useSourceBoard();
  const lists = selectors.useLists();
  const parent = lists.flatMap((list) => list.cards).find((candidate) => candidate.id === card.parentId);
  if (!card.parentId) return null;
  return (
    <div
      style={{ marginTop: 8 }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <small>Parent</small>
      {parent ? (
        <button
          type="button"
          style={{
            background: 'transparent',
            color: 'var(--main-color)',
            border: 0,
            padding: '4px 0',
            cursor: 'pointer',
            textAlign: 'left',
            overflowWrap: 'anywhere',
          }}
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent(source ? 'code-kanban-reveal-source-card' : 'code-kanban-reveal-parent', {
                detail: source ? { boardId: source.boardId, cardId: parent.id } : parent.id,
              })
            )
          }
        >
          {parent.title}
        </button>
      ) : (
        <span>Unavailable parent (archived or removed)</span>
      )}
    </div>
  );
}

export function useWorkItemTaskConversion(card: Card) {
  const board = selectors.useKanban();
  const convert = kanbanActions.useConvertWorkItemToTask();
  return { onConvertToTask: () => convert(card.id), convertToTaskDisabled: !canConvertWorkItemToTask(board, card.id) };
}
