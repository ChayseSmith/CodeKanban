import * as React from 'react';
import { styled } from 'styled-components';
import { type WorkItem, workItemKey } from '../../boardCatalog';

const Group = styled.details`
  margin: 8px 0;
  color: var(--text-color);
  > summary {
    padding: 6px;
    cursor: pointer;
    overflow-wrap: anywhere;
    background: var(--secondary-background-color);
  }
  > div {
    padding-left: 12px;
  }
`;

export function CatalogHierarchy({
  items,
  children,
}: {
  items: WorkItem[];
  children: (item: WorkItem) => React.ReactNode;
}) {
  const boards = new Map<string, { label: string; columns: Map<string, { title: string; items: WorkItem[] }> }>();
  for (const item of items) {
    let board = boards.get(item.boardId);
    if (!board) {
      board = { label: item.boardLabel, columns: new Map() };
      boards.set(item.boardId, board);
    }
    let column = board.columns.get(item.listId);
    if (!column) {
      column = { title: item.listTitle, items: [] };
      board.columns.set(item.listId, column);
    }
    column.items.push(item);
  }
  return (
    <>
      {[...boards].map(([boardId, board]) => (
        <Group key={boardId} open>
          <summary>{board.label}</summary>
          <div>
            {[...board.columns].map(([listId, column]) => (
              <Group key={listId} open>
                <summary>{column.title}</summary>
                <div>
                  {column.items.map((item) => (
                    <div key={workItemKey(item)}>{children(item)}</div>
                  ))}
                </div>
              </Group>
            ))}
          </div>
        </Group>
      ))}
    </>
  );
}

export function CatalogTasks({ item, children }: { item: WorkItem; children: React.ReactNode }) {
  const tasks = item.card.checkboxes;
  if (tasks.length <= 1) return <>{children}</>;
  return (
    <Group open>
      <summary>
        Tasks ({tasks.filter((task) => task.checked).length}/{tasks.length})
      </summary>
      <div>{children}</div>
    </Group>
  );
}
