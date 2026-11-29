// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { convertTaskToWorkItem, newCard } from '../kanban/models/kanban';
import { TaskContextMenu } from '../kanban/components/TaskContextMenu';

afterEach(cleanup);
it.each([false, true])('converts a task (completed: %s) into its completion column atomically', (checked) => {
  const owner = {
    ...newCard('story', 'later'),
    title: 'Story',
    checkboxes: [
      { id: 'task', title: 'Exact task title', checked },
      { id: 'keep', title: 'Keep', checked: false },
    ],
  };
  const lists = [
    { id: 'first', title: 'First', cards: [] },
    { id: 'later', title: 'Later', cards: [owner] },
  ];
  const result = convertTaskToWorkItem(lists, 'story', 'task');
  const created = checked ? result[1].cards[1] : result[0].cards[0];
  expect(created).toMatchObject({
    title: 'Exact task title',
    listId: checked ? 'later' : 'first',
    checkboxes: [],
    parentId: 'story',
  });
  expect(created.id).not.toBe('task');
  expect(result[1].cards[0].checkboxes.map((task) => task.id)).toEqual(['keep']);
  expect(owner.checkboxes).toHaveLength(2);
  expect(convertTaskToWorkItem(result, 'story', 'task')).toBe(result);
});
it('preserves the owner when the first column is also its column', () => {
  const lists = [
    {
      id: 'first',
      title: 'First',
      cards: [
        { ...newCard('story', 'first'), title: 'Story', checkboxes: [{ id: 'task', title: 'Task', checked: false }] },
      ],
    },
  ];
  const result = convertTaskToWorkItem(lists, 'story', 'task');
  expect(result[0].cards.map((card) => card.title)).toEqual(['Story', 'Task']);
  expect(result[0].cards[0].checkboxes).toEqual([]);
  expect(result[0].cards[1].parentId).toBe('story');
});
it('opens the task action first without opening the parent menu or navigating', () => {
  const parent = vi.fn();
  const convert = vi.fn();
  render(
    <div onContextMenu={parent}>
      <TaskContextMenu title="Task" onConvert={convert}>
        <span>Task</span>
      </TaskContextMenu>
    </div>
  );
  fireEvent.contextMenu(screen.getByText('Task'));
  expect(screen.getAllByRole('menuitem')[0].textContent).toBe('Convert to Work Item');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Convert to Work Item' }));
  expect(convert).toHaveBeenCalledOnce();
  expect(parent).not.toHaveBeenCalled();
});
it('does not offer conversion for read-only tasks', () => {
  render(
    <TaskContextMenu title="Task" enabled={false} onConvert={vi.fn()}>
      <span>Task</span>
    </TaskContextMenu>
  );
  fireEvent.contextMenu(screen.getByText('Task'));
  expect(screen.queryByRole('menu')).toBeNull();
});

it('offers Delete task after conversion and invokes only task deletion', () => {
  const remove = vi.fn(),
    convert = vi.fn(),
    parent = vi.fn();
  render(
    <div onContextMenu={parent}>
      <TaskContextMenu title="Task" onConvert={convert} onDelete={remove}>
        <span>Task</span>
      </TaskContextMenu>
    </div>
  );
  fireEvent.contextMenu(screen.getByText('Task'));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Convert to Work Item',
    'Delete task',
  ]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete task' }));
  expect(remove).toHaveBeenCalledOnce();
  expect(convert).not.toHaveBeenCalled();
  expect(parent).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).toBeNull();
});
