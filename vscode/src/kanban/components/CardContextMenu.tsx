import * as React from 'react';
import { createPortal } from 'react-dom';
import { styled } from 'styled-components';

const Menu = styled.div`
  position: fixed;
  z-index: 1000;
  min-width: 190px;
  max-width: calc(100vw - 16px);
  padding: 4px;
  border: 1px solid var(--form-border-color);
  border-radius: var(--border-radius);
  background: var(--primary-background-color);
  color: var(--text-color);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  font: 0.875rem var(--font-family);
  button {
    display: block;
    width: 100%;
    padding: 8px 12px;
    border: none;
    border-radius: var(--border-radius);
    background: transparent;
    color: inherit;
    text-align: left;
    font: inherit;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  button:not(:disabled):hover,
  button:focus-visible {
    background: var(--selected-color);
    outline: none;
  }
  button[data-danger] {
    color: var(--danger-color);
  }
  p {
    margin: 8px 12px;
  }
`;

export function useCardContextMenu({
  title,
  enabled = true,
  extraActions = [],
  onEdit,
  onDelete,
  onMove,
  onMoveToColumn,
  onConvert,
  onParent,
  onDeleteTask,
  onConvertToTask,
  convertToTaskDisabled = false,
}: {
  title: string;
  enabled?: boolean;
  extraActions?: Array<{ label: string; onSelect: () => void }>;
  onConvertToTask?: () => void;
  convertToTaskDisabled?: boolean;
  onDeleteTask?: () => void;
  onParent?: () => void;
  onConvert?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onMove?: () => void;
  onMoveToColumn?: () => void;
}) {
  const [position, setPosition] = React.useState<{ x: number; y: number }>();
  const [confirming, setConfirming] = React.useState(false);
  const menu = React.useRef<HTMLDivElement>(null);
  const origin = React.useRef<HTMLElement>();
  const close = React.useCallback((restoreFocus = false) => {
    setPosition(undefined);
    setConfirming(false);
    if (restoreFocus) origin.current?.focus();
  }, []);

  React.useLayoutEffect(() => {
    if (!position || !menu.current) return;
    const rect = menu.current.getBoundingClientRect();
    menu.current.style.left = `${Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8))}px`;
    menu.current.style.top = `${Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8))}px`;
    menu.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [position, confirming]);

  React.useEffect(() => {
    if (!position) return;
    const outside = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    const dismiss = () => close();
    document.addEventListener('mousedown', outside);
    window.addEventListener('blur', dismiss);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('code-kanban-context-menu', dismiss);
    return () => {
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('code-kanban-context-menu', dismiss);
    };
  }, [position, close]);

  const open = (element: HTMLElement, x: number, y: number) => {
    if (!enabled || element.closest('fieldset:disabled')) return;
    window.dispatchEvent(new Event('code-kanban-context-menu'));
    origin.current = element;
    setConfirming(false);
    setPosition({ x, y });
  };
  const activate = (action: () => void) => {
    close();
    action();
  };
  const handlers = {
    onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      open(event.currentTarget, event.clientX, event.clientY);
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      open(event.currentTarget, rect.left + 12, rect.top + 12);
    },
  };
  const contextMenu =
    position &&
    createPortal(
      <Menu
        ref={menu}
        role="menu"
        aria-label={`Actions for ${title}`}
        style={{ left: position.x, top: position.y }}
        onClick={(event) => event.stopPropagation()}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.preventDefault();
            close(true);
          }
          if (event.key === 'Tab') close();
          const buttons = [...(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? buttons.length - 1
                  : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[next]?.focus();
          }
        }}
      >
        {confirming ? (
          <>
            <p role="status">Permanently delete this card?</p>
            <button role="menuitem" type="button" onClick={() => close(true)}>
              Cancel
            </button>
            <button
              role="menuitem"
              type="button"
              data-danger
              aria-label={`Confirm delete ${title}`}
              onClick={() => activate(onDelete!)}
            >
              Delete permanently
            </button>
          </>
        ) : (
          <>
            {extraActions.map(({ label, onSelect }) => (
              <button key={label} role="menuitem" type="button" onClick={() => activate(onSelect)}>
                {label}
              </button>
            ))}
            {onConvert && (
              <button role="menuitem" type="button" onClick={() => activate(onConvert)}>
                Convert to Work Item
              </button>
            )}
            {onDeleteTask && (
              <button role="menuitem" type="button" data-danger onClick={() => activate(onDeleteTask)}>
                Delete task
              </button>
            )}
            {onEdit && (
              <button role="menuitem" type="button" onClick={() => activate(onEdit)}>
                Edit
              </button>
            )}
            {onParent && (
              <button role="menuitem" type="button" onClick={() => activate(onParent)}>
                Set parent...
              </button>
            )}
            {onMoveToColumn && (
              <button role="menuitem" type="button" onClick={() => activate(onMoveToColumn)}>
                Move to column…
              </button>
            )}
            {onMove && (
              <button role="menuitem" type="button" onClick={() => activate(onMove)}>
                Move to board…
              </button>
            )}
            {onConvertToTask && (
              <button
                role="menuitem"
                type="button"
                disabled={convertToTaskDisabled}
                onClick={() => activate(onConvertToTask)}
              >
                Convert to task
              </button>
            )}
            {onDelete && (
              <button role="menuitem" type="button" data-danger onClick={() => setConfirming(true)}>
                Delete
              </button>
            )}
          </>
        )}
      </Menu>,
      document.body
    );
  return { handlers, contextMenu };
}
