import * as React from 'react';
import { createPortal } from 'react-dom';
import { styled } from 'styled-components';
import { Input } from './shared/Input';
import { kanbanActions } from '../store';
import { Dialog, Field, Overlay } from './WorkItemParent';
import { recentColumnColors, rememberColumnColor } from './ColumnColorDialog';

const AddButton = styled.button`
  width: 100%;
  box-sizing: border-box;
  margin: 4px 0 10px;
  background: transparent;
  border: 1px dashed var(--secondary-text-color);
  border-radius: 4px;
  padding: 6px;
  cursor: pointer;
  color: var(--secondary-text-color);
  font-size: 0.8rem;
  &:hover {
    background-color: var(--card-background-color);
  }
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;
export function useCreateColumn(beforeId?: string) {
  const create = kanbanActions.useCreateColumn();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState('#9ca3af');
  const [recent, setRecent] = React.useState<string[]>([]);
  const [error, setError] = React.useState<string>();
  const dialog = React.useRef<HTMLDivElement>(null);
  const origin = React.useRef<HTMLElement>();
  React.useEffect(() => {
    if (!open) return;
    dialog.current?.querySelector('input')?.focus();
    return () => origin.current?.focus();
  }, [open]);
  const close = () => setOpen(false);
  const submit = () => {
    const failure = create(name, color, beforeId);
    if (failure) {
      setError(failure);
      return;
    }
    rememberColumnColor(color);
    close();
  };
  const columnDialog =
    open &&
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
          aria-label={beforeId === undefined ? 'Add column' : 'Insert column'}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') close();
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'text') {
              event.preventDefault();
              submit();
            }
            if (event.key === 'Tab') {
              const controls = [
                ...(dialog.current?.querySelectorAll<HTMLElement>('input, button:not(:disabled)') ?? []),
              ];
              const index = controls.indexOf(document.activeElement as HTMLElement);
              event.preventDefault();
              controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
            }
          }}
        >
          <Field>
            Column name
            <Input
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError(undefined);
              }}
            />
          </Field>
          <Field style={{ marginTop: 12 }}>
            Column color
            <input
              aria-label="Column color"
              type="color"
              value={color}
              onChange={(event) => setColor(event.target.value)}
            />
          </Field>
          <p>Recent colors</p>
          {recent.length ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {recent.map((item) => (
                <button
                  type="button"
                  key={item}
                  aria-label={`Use ${item}`}
                  title={item}
                  aria-pressed={color === item}
                  style={{
                    width: 28,
                    height: 28,
                    padding: 0,
                    background: item,
                    border: color === item ? '2px solid var(--text-color)' : '1px solid #808080',
                  }}
                  onClick={() => setColor(item)}
                />
              ))}
            </div>
          ) : (
            <small>No recent colors yet.</small>
          )}
          {error && <p role="alert">{error}</p>}
          <div>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="button" disabled={!name.trim()} onClick={submit}>
              {beforeId === undefined ? 'Add column' : 'Insert column'}
            </button>
          </div>
        </Dialog>
      </Overlay>,
      document.body
    );
  return {
    columnDialog,
    onCreateColumn: () => {
      origin.current = document.activeElement as HTMLElement;
      setName('');
      setColor('#9ca3af');
      setRecent(recentColumnColors());
      setError(undefined);
      setOpen(true);
    },
  };
}
export function AddColumn({ disabled = false }: { disabled?: boolean }) {
  const { onCreateColumn, columnDialog } = useCreateColumn();
  return (
    <>
      <AddButton type="button" disabled={disabled} onClick={onCreateColumn}>
        + Add column
      </AddButton>
      {columnDialog}
    </>
  );
}
