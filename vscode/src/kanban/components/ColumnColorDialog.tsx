import * as React from 'react';
import { createPortal } from 'react-dom';
import { type List } from '../models/kanban';
import { kanbanActions } from '../store';
import { Dialog, Field, Overlay } from './WorkItemParent';

const storageKey = 'code-kanban.recent-column-colors';
const isColor = (color: unknown): color is string => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
export function recentColumnColors(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(saved)
      ? [...new Set(saved.filter(isColor).map((color) => color.toLowerCase()))].slice(0, 6)
      : [];
  } catch {
    return [];
  }
}
export function rememberColumnColor(color: string) {
  if (!isColor(color)) return;
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify(
        [color.toLowerCase(), ...recentColumnColors().filter((item) => item !== color.toLowerCase())].slice(0, 6)
      )
    );
  } catch {
    /* Color changes still work when storage is unavailable. */
  }
}
export function useColumnColorDialog(list: List) {
  const update = kanbanActions.useUpdateList();
  const [open, setOpen] = React.useState(false);
  const [color, setColor] = React.useState('#9ca3af');
  const [recent, setRecent] = React.useState<string[]>([]);
  const dialog = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (open) dialog.current?.querySelector('input')?.focus();
  }, [open]);
  const close = () => setOpen(false);
  const colorDialog =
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
          aria-label={`Color for ${list.title}`}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') close();
            if (event.key === 'Tab') {
              const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('input, button') ?? [])];
              const index = controls.indexOf(document.activeElement as HTMLElement);
              event.preventDefault();
              controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
            }
          }}
        >
          <Field>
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
                  key={item}
                  type="button"
                  aria-label={`Use ${item}`}
                  title={item}
                  aria-pressed={color.toLowerCase() === item}
                  style={{
                    background: item,
                    width: 28,
                    height: 28,
                    padding: 0,
                    border: color.toLowerCase() === item ? '2px solid var(--text-color)' : '1px solid #808080',
                  }}
                  onClick={() => setColor(item)}
                />
              ))}
            </div>
          ) : (
            <small>No recent colors yet.</small>
          )}
          <div>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                update({ ...list, color: undefined });
                close();
              }}
            >
              Reset to default
            </button>
            <button
              type="button"
              onClick={() => {
                rememberColumnColor(color);
                update({ ...list, color });
                close();
              }}
            >
              Apply
            </button>
          </div>
        </Dialog>
      </Overlay>,
      document.body
    );
  return {
    colorDialog,
    onChangeColor: () => {
      setColor(isColor(list.color) ? list.color : '#9ca3af');
      setRecent(recentColumnColors());
      setOpen(true);
    },
  };
}
