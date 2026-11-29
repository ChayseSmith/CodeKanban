import * as React from 'react';
import { createPortal } from 'react-dom';
import { type Card } from '../models/kanban';
import { selectors, kanbanActions } from '../store';
import { Dialog, Field, Overlay } from './WorkItemParent';

export function useMoveToColumn(card: Card) {
  const lists = selectors.useLists();
  const move = kanbanActions.useMoveCardAcrossList();
  const [open, setOpen] = React.useState(false);
  const [destination, setDestination] = React.useState('');
  const dialog = React.useRef<HTMLDivElement>(null);
  const origin = React.useRef<HTMLElement>();
  const owner = lists.find((list) => list.cards.some((item) => item.id === card.id));
  React.useEffect(() => {
    if (!open) return;
    dialog.current?.querySelector('select')?.focus();
    return () => origin.current?.focus();
  }, [open]);
  const close = () => setOpen(false);
  const columnPicker =
    open &&
    owner &&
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
          aria-label={`Move ${card.title} to column`}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') close();
            if (event.key === 'Tab') {
              const controls = [
                ...(dialog.current?.querySelectorAll<HTMLElement>('select, button:not(:disabled)') ?? []),
              ];
              const index = controls.indexOf(document.activeElement as HTMLElement);
              event.preventDefault();
              controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
            }
          }}
        >
          <Field>
            Move to column
            <select
              aria-label="Destination column"
              value={destination}
              style={{ color: lists.find((list) => list.id === destination)?.color ?? 'var(--text-color)' }}
              onChange={(event) => setDestination(event.target.value)}
            >
              {lists.map((list) => (
                <option key={list.id} value={list.id} style={{ color: list.color ?? 'var(--text-color)' }}>
                  {list.title}
                  {list.id === owner.id ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!lists.some((list) => list.id === destination)}
            onClick={() => {
              const target = lists.find((list) => list.id === destination);
              if (target && target.id !== owner.id) {
                move(
                  owner.id,
                  owner.cards.findIndex((item) => item.id === card.id),
                  target.id,
                  target.cards.length
                );
              }
              close();
            }}
          >
            Move
          </button>
        </Dialog>
      </Overlay>,
      document.body
    );
  return {
    columnPicker,
    onMoveToColumn: () => {
      origin.current = document.activeElement as HTMLElement;
      setDestination(owner?.id ?? '');
      setOpen(true);
    },
  };
}
