// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'jotai';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkItemChildren } from '../kanban/components/WorkItemChildren';
import { actions } from '../kanban/store';
import { newCard, type Kanban } from '../kanban/models/kanban';
import { vscode } from '../vscode';

vi.mock('../vscode', () => ({ vscode: { postMessage: vi.fn() } }));
afterEach(cleanup);
const parent = { ...newCard('parent', 'first'), title: 'Parent' };
const child = (id: string) => ({ ...newCard(id, 'stale-column-id'), title: id, parentId: parent.id });
const board = (): Kanban => ({
  lists: [
    { id: 'first', title: 'First', color: '#ff0000', cards: [parent, child('Start')] },
    { id: 'second', title: 'Second', color: '#0000ff', cards: [child('Middle')] },
    {
      id: 'third',
      title: 'Third',
      color: '#00ff00',
      cards: [
        child('End'),
        { ...child('Grandchild'), parentId: 'Middle' },
        { ...child('Unrelated'), parentId: undefined },
      ],
    },
  ],
  archive: { lists: [], cards: [child('Archived')] },
  settings: { labels: [] },
});
function Harness({ board, onReveal }: { board: Kanban; onReveal?: () => void }) {
  const set = actions.useSetKanban();
  React.useEffect(() => set(board), [board]);
  return <WorkItemChildren card={parent} onReveal={onReveal} />;
}
const progress = (title: string) => {
  const section = screen.getByLabelText('Children of Parent') as HTMLDetailsElement;
  section.open = true;
  return screen.getByRole('progressbar', { name: `Column progress for ${title}` });
};
it('shows direct active children with empty, half and full bars in their actual column colors', () => {
  render(
    <Provider>
      <Harness board={board()} />
    </Provider>
  );
  for (const [title, value, width, color] of [
    ['Start', 0, '0%', 'rgb(255, 0, 0)'],
    ['Middle', 50, '50%', 'rgb(0, 0, 255)'],
    ['End', 100, '100%', 'rgb(0, 255, 0)'],
  ] as const) {
    const bar = progress(title);
    expect(bar.getAttribute('aria-valuenow')).toBe(String(value));
    const fill = bar.firstElementChild as HTMLElement;
    expect(fill.style.width).toBe(width);
    expect(fill.style.backgroundColor).toBe(color);
  }
  expect(progress('Middle').getAttribute('aria-valuetext')).toBe('Column 2 of 3: Second');
  for (const title of ['Grandchild', 'Unrelated', 'Archived']) expect(screen.queryByText(title)).toBeNull();
});
it('updates progress after a child moves and columns are reordered or recolored', () => {
  const original = board();
  const view = render(
    <Provider>
      <Harness board={original} />
    </Provider>
  );
  const updated = structuredClone(original);
  updated.lists[2].cards.push(updated.lists[1].cards.pop()!);
  updated.lists[2].color = '#ff00ff';
  view.rerender(
    <Provider>
      <Harness board={updated} />
    </Provider>
  );
  expect(progress('Middle').getAttribute('aria-valuenow')).toBe('100');
  expect((progress('Middle').firstElementChild as HTMLElement).style.backgroundColor).toBe('rgb(255, 0, 255)');
  const reversed = { ...updated, lists: [...updated.lists].reverse() };
  view.rerender(
    <Provider>
      <Harness board={reversed} />
    </Provider>
  );
  expect(progress('Middle').getAttribute('aria-valuenow')).toBe('0');
});
it('uses an empty progress bar on a single-column board', () => {
  const single = board();
  single.lists = [single.lists[0]];
  render(
    <Provider>
      <Harness board={single} />
    </Provider>
  );
  expect(progress('Start').getAttribute('aria-valuenow')).toBe('0');
});
it('reveals a child without bubbling clicks or double-clicks to the parent card', () => {
  const reveal = vi.fn(),
    onClick = vi.fn(),
    onDoubleClick = vi.fn(),
    event = vi.fn();
  window.addEventListener('code-kanban-reveal-parent', event);
  try {
    render(
      <Provider>
        <div onClick={onClick} onDoubleClick={onDoubleClick}>
          <Harness board={board()} onReveal={reveal} />
        </div>
      </Provider>
    );
    (screen.getByLabelText('Children of Parent') as HTMLDetailsElement).open = true;
    fireEvent.click(screen.getByRole('button', { name: 'Middle' }));
    fireEvent.doubleClick(screen.getByRole('button', { name: 'Middle' }));
    expect(reveal).toHaveBeenCalledOnce();
    expect((event.mock.calls[0][0] as CustomEvent).detail).toBe('Middle');
    expect(onClick).not.toHaveBeenCalled();
    expect(onDoubleClick).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('code-kanban-reveal-parent', event);
  }
});
it('hides the section when there are no children', () => {
  render(
    <Provider>
      <Harness board={{ ...board(), lists: [] }} />
    </Provider>
  );
  expect(screen.queryByLabelText('Children of Parent')).toBeNull();
});

it('opens the child menu and moves the child from its actual column without opening the parent menu', () => {
  const parentMenu = vi.fn();
  render(<Provider><div onContextMenu={parentMenu}><Harness board={board()} /></div></Provider>);
  (screen.getByLabelText('Children of Parent') as HTMLDetailsElement).open = true;
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Middle' }));
  expect(screen.getByRole('menu', { name: 'Actions for Middle' })).toBeTruthy();
  expect(parentMenu).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('menuitem', { name: 'Move to board…' }));
  expect(vscode.postMessage).toHaveBeenCalledWith({ type: 'move-work-item', listId: 'second', cardId: 'Middle' });
});
