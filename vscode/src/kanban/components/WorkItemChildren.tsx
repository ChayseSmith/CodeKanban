import * as React from 'react';
import { styled } from 'styled-components';
import { type Card } from '../models/kanban';
import { selectors } from '../store';
import { useSourceBoard, kanbanActions } from '../store';
import { useCardContextMenu } from './CardContextMenu';
import { useMoveToColumn } from './MoveToColumn';
import { useParentPicker, useWorkItemTaskConversion } from './WorkItemParent';
import { vscode } from '../../vscode';

const Section = styled.details`
  margin-top: 8px;
  summary {
    cursor: pointer;
    font-size: 0.75rem;
    color: var(--secondary-text-color);
  }
  small {
    display: block;
    color: var(--secondary-text-color);
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 4px 0 0;
  }
  li {
    margin: 6px 0;
  }
  button {
    display: block;
    width: 100%;
    background: transparent;
    color: var(--main-color);
    border: 0;
    padding: 4px 0;
    cursor: pointer;
    text-align: left;
    overflow-wrap: anywhere;
    font: inherit;
  }
`;
const Progress = styled.div`
  height: 3px;
  width: 100%;
  margin-top: 3px;
  border-radius: 2px;
  overflow: hidden;
  background: #808080;
  span {
    display: block;
    height: 100%;
  }
`;

function ChildEntry({ child, list, index, count, onReveal, onEdit, openInNewWindow, enabled }: {
  child: Card; list: { id: string; title: string; color?: string }; index: number; count: number;
  onReveal: () => void; onEdit?: (child: Card, listId: string) => void; openInNewWindow?: boolean; enabled: boolean;
}) {
  const source = useSourceBoard();
  const remove = kanbanActions.useDeleteActiveCard();
  const { onParent, picker } = useParentPicker(child);
  const { onMoveToColumn, columnPicker } = useMoveToColumn(child);
  const conversion = useWorkItemTaskConversion(child);
  const target = { targetId: source?.boardId, listId: list.id, cardId: child.id, archived: false };
  const { handlers, contextMenu } = useCardContextMenu({
    title: child.title, enabled, onParent, onMoveToColumn, ...conversion,
    onEdit: onEdit ? () => onEdit(child, list.id) : undefined,
    onDelete: () => remove(list.id, child.id),
    onMove: () => vscode.postMessage(source ? { type: 'move-source-work-item', ...target } : { type: 'move-work-item', listId: list.id, cardId: child.id }),
    extraActions: source && openInNewWindow ? [{ label: 'Open in new window', onSelect: () => vscode.postMessage({ type: 'open-source-window', ...target }) }] : [],
  });
  const progress = count > 1 ? (index / (count - 1)) * 100 : 0;
  return <li {...handlers}>
    <button type="button" onClick={onReveal}>{child.title}</button>
    <small>{list.title}</small>
    <Progress role="progressbar" aria-label={`Column progress for ${child.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-valuetext={`Column ${index + 1} of ${count}: ${list.title}`}>
      <span style={{ width: `${progress}%`, backgroundColor: list.color ?? 'var(--primary-color)' }} />
    </Progress>
    {picker}{columnPicker}{contextMenu}
  </li>;
}

export function WorkItemChildren({ card, onReveal, onEdit, openInNewWindow, menuEnabled = true }: { card: Card; onReveal?: () => void; onEdit?: (child: Card, listId: string) => void; openInNewWindow?: boolean; menuEnabled?: boolean }) {
  const source = useSourceBoard();
  const lists = selectors.useLists();
  const children = lists.flatMap((list, index) =>
    list.cards
      .filter((child) => child.parentId === card.id && child.id !== card.id)
      .map((child) => ({ child, list, index }))
  );
  if (!children.length) return null;
  return (
    <Section
      aria-label={`Children of ${card.title}`}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <summary>Children ({children.length})</summary>
      <ul>
        {children.map(({ child, list, index }) => (
          <ChildEntry key={child.id} child={child} list={list} index={index} count={lists.length} enabled={menuEnabled} onEdit={onEdit} openInNewWindow={openInNewWindow} onReveal={() => {
            onReveal?.();
            window.dispatchEvent(new CustomEvent(source ? 'code-kanban-reveal-source-card' : 'code-kanban-reveal-parent', {
              detail: source ? { boardId: source.boardId, cardId: child.id } : child.id,
            }));
          }} />
        ))}
      </ul>
    </Section>
  );
}
