import { TaskContextMenu } from './TaskContextMenu';
import * as React from 'react';
import { styled } from 'styled-components';
import { type Card } from '../models/kanban';
import { selectors, kanbanActions } from '../store';

const Tasks = styled.ul`
  list-style: none;
  margin: 6px 0;
  padding: 0;
  color: var(--text-color);
  font-size: 0.85em;
  cursor: default;
  label {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 3px 0;
    cursor: pointer;
  }
  input {
    flex-shrink: 0;
    margin: 2px 0 0;
  }
  span {
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  input:checked + span {
    text-decoration: line-through;
    color: var(--secondary-text-color);
  }
`;

export function CardChecklist({ card, listId, readOnly = false }: { card: Card; listId?: string; readOnly?: boolean }) {
  const convert = kanbanActions.useConvertTaskToWorkItem();
  const lists = selectors.useLists();
  const deleteTask = kanbanActions.useDeleteCheckBox();
  const updateCheckbox = kanbanActions.useUpdateCheckBox();
  const owner = lists.find(
    (list) => (listId === undefined || list.id === listId) && list.cards.some((item) => item.id === card.id)
  );
  const tasks = [...card.checkboxes].sort((a, b) => Number(a.checked) - Number(b.checked));
  if (!tasks.length) return null;
  return (
    <Tasks
      aria-label={`Tasks for ${card.title}`}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {tasks.map((task) => (
        <li key={task.id}>
          <TaskContextMenu
            title={task.title}
            enabled={!readOnly && !!owner}
            onConvert={() => convert(card.id, task.id)}
            onDelete={() => {
              if (owner && !readOnly) deleteTask(owner, card, task.id);
            }}
          >
            <label>
              <input
                type="checkbox"
                aria-label={`Complete ${task.title}`}
                checked={task.checked}
                disabled={readOnly || !owner}
                onChange={(event) => {
                  if (owner && !readOnly) updateCheckbox(owner, card, { ...task, checked: event.target.checked });
                }}
              />
              <span>{task.title}</span>
            </label>
          </TaskContextMenu>
        </li>
      ))}
    </Tasks>
  );
}
