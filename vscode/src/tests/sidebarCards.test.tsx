// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../kanban/App';
import { rememberColumnColor, recentColumnColors } from '../kanban/components/ColumnColorDialog';
import { type Kanban } from '../kanban/models/kanban';
import { type BoardNavigation } from '../boardNavigation';

const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../vscode', () => ({ vscode: { postMessage }, setMessageBoardId: vi.fn() }));

const board: Kanban = {
  lists: [
    {
      id: 'active',
      title: 'Active',
      cards: [
        {
          id: 'card',
          listId: 'stale-list-id',
          title: 'Original title',
          description: 'Original description',
          dueDate: undefined,
          labels: [],
          checkboxes: [],
          comments: [],
        },
      ],
    },
  ],
  archive: { cards: [], lists: [] },
  settings: { labels: [] },
};

const savedBoard = (): Kanban =>
  postMessage.mock.calls.filter(([message]) => message.type === 'edit').at(-1)![0].kanban;

const load = async () => {
  await act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'update', title: '.todo', text: JSON.stringify(board) },
      })
    );
  });
};

describe('sidebar card actions', () => {
  beforeEach(async () => {
    postMessage.mockClear();
    Object.assign(window, {
      codeKanbanMode: 'sidebar',
      settings: { showDescription: true, showTaskList: true },
    });
    Object.assign(globalThis, { codeKanbanMode: 'sidebar', settings: window.settings });
    render(
      <Provider>
        <MemoryRouter initialEntries={['/sidebar']}>
          <App />
        </MemoryRouter>
      </Provider>
    );
    await load();
    postMessage.mockClear();
  });

  afterEach(() => {
    cleanup();
    delete (window as unknown as { codeKanbanSection?: string }).codeKanbanSection;
  });

  it('enables recurrence under Time and creates the next iteration through Move to column', async () => {
    const data = structuredClone(board);
    data.lists.push({ id: 'done', title: 'Done', cards: [] });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(data) } })
      )
    );
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit card' });
    fireEvent.click(within(editor).getByText('Time', { selector: 'summary' }));
    fireEvent.click(within(editor).getByRole('checkbox', { name: 'Recurring' }));
    expect(savedBoard().lists[0].cards[0]).toMatchObject({ recurring: true, iteration: 0 });
    expect(within(editor).getByLabelText('Iteration').textContent).toBe('0');
    fireEvent.click(within(editor).getByRole('button', { name: 'Close card editor' }));
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Move to column/ }));
    fireEvent.change(screen.getByLabelText('Destination column'), { target: { value: 'done' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    const saved = savedBoard();
    expect(saved.lists[0].cards[0]).toMatchObject({
      title: 'Original title',
      description: 'Original description',
      iteration: 1,
    });
    expect(saved.lists[1].cards[0]).toMatchObject({ id: 'card', recurring: true, iteration: 0 });
    expect(screen.getByText('Iteration: 1')).toBeTruthy();
    expect(screen.getByText('Iteration: 0')).toBeTruthy();
  });

  it('groups the editor in collapsed sections with Comments expanded and history nested under Time', () => {
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit card' });
    const sections = [...editor.querySelectorAll<HTMLDetailsElement>('[data-editor-section]')];
    expect(sections.map((section) => section.dataset.editorSection)).toEqual([
      'Time',
      'Fields',
      'Relational',
      'Comments',
    ]);
    expect(sections.map((section) => section.open)).toEqual([false, false, false, true]);
    expect(within(editor).getByPlaceholderText('Enter a comment').closest('[data-editor-section]')).toBe(sections[3]);
    expect(within(editor).getByLabelText('Priority').closest('[data-editor-section]')).toBe(sections[1]);
    expect(within(editor).getByLabelText('Parent work item').closest('[data-editor-section]')).toBe(sections[2]);
    expect(within(editor).getByLabelText('ADO WorkItem').closest('[data-editor-section]')).toBe(sections[2]);
    expect(within(editor).getByLabelText('SM Item').closest('[data-editor-section]')).toBe(sections[2]);
    const history = within(editor).getByText('Work item history (0)').closest('details')!;
    expect(history.parentElement!.closest('[data-editor-section]')).toBe(sections[0]);
    expect(history.open).toBe(false);
    fireEvent.click(within(editor).getByText('Time', { selector: 'summary' }));
    expect(sections[0].open).toBe(true);
    fireEvent.click(within(editor).getByText('Work item history (0)'));
    expect(history.open).toBe(true);
    fireEvent.click(within(editor).getByText('Comments', { selector: 'summary' }));
    expect(sections[3].open).toBe(false);
    fireEvent.click(within(editor).getByRole('button', { name: 'Close card editor' }));
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(
      [...screen.getByRole('dialog').querySelectorAll<HTMLDetailsElement>('[data-editor-section]')].map(
        (section) => section.open
      )
    ).toEqual([false, false, false, true]);
  });

  it('opens and removes file bookmarks in Relational', async () => {
    const data = structuredClone(board);
    data.lists[0].cards[0].bookmarks = [{ id: 'bookmark', uri: 'file:///workspace/file.ts', line: 2, character: 5 }];
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(data) } })
      )
    );
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit card' });
    fireEvent.click(within(editor).getByText('Relational', { selector: 'summary' }));
    const bookmarks = within(editor).getByRole('region', { name: 'File bookmarks' });
    fireEvent.click(within(bookmarks).getByRole('button', { name: 'file.ts:3' }));
    expect(postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'open-work-item-bookmark',
        uri: 'file:///workspace/file.ts',
        line: 2,
        character: 5,
      })
    );
    fireEvent.click(
      within(bookmarks).getByRole('button', { name: 'Remove bookmark file.ts:3' })
    );
    expect(savedBoard().lists[0].cards[0].bookmarks).toEqual([]);
  });

  it('edits, reloads, and clears Deadline while keeping the Time section expanded', async () => {
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit card' });
    fireEvent.click(within(editor).getByText('Time', { selector: 'summary' }));
    const input = within(editor).getByLabelText('Due date') as HTMLInputElement;
    expect(input.value).toBe('');
    const local = '2026-12-10T15:30:00';
    fireEvent.change(input, { target: { value: local } });
    const saved = savedBoard();
    expect(saved.lists[0].cards[0].dueDate?.toISOString()).toBe(new Date(local).toISOString());
    expect(input.closest('details')!.open).toBe(true);
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(saved) } })
      )
    );
    expect(new Date(input.value).getTime()).toBe(new Date(local).getTime());
    fireEvent.click(within(editor).getByRole('button', { name: 'Clear due date' }));
    expect(savedBoard().lists[0].cards[0].dueDate).toBeUndefined();
    expect(input.value).toBe('');
    expect(input.closest('details')!.open).toBe(true);
    expect(within(editor).getByText('Original description').closest('details')).toBeNull();
  });

  it('searches and filters the selected board without removing hidden cards when adding work', async () => {
    const data = structuredClone(board);
    data.lists[0].cards.push({ ...data.lists[0].cards[0], id: 'visible', title: 'Visible item' });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(data) } })
      )
    );
    fireEvent.click(screen.getByText('Search, filters and sorting'));
    fireEvent.change(screen.getByLabelText('Search board work items'), { target: { value: 'Visible item' } });
    expect(screen.queryByLabelText('Work item Original title')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Add card' }));
    const input = screen.getByPlaceholderText(/Card title/);
    fireEvent.change(input, { target: { value: 'New card' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(savedBoard().lists[0].cards.map((card) => card.title)).toEqual([
      'Original title',
      'Visible item',
      'New card',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByLabelText('Work item Original title')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add filter' }));
    fireEvent.change(screen.getByLabelText('Filter field 1'), { target: { value: 'difficultyEstimation' } });
    fireEvent.change(screen.getByLabelText('Comparison 1'), { target: { value: 'empty' } });
    expect(screen.getByLabelText('Work item Original title')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search board work items'), { target: { value: 'not found' } });
    expect(document.querySelector('[data-column-id="active"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(document.querySelector('[data-column-id="active"]')).toBeTruthy();
  });

  it('appends a column with its entered name as ID and title and selected color', () => {
    fireEvent.click(screen.getByRole('button', { name: '+ Add column' }));
    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: '  Ready for QA  ' } });
    fireEvent.change(screen.getByLabelText('Column color'), { target: { value: '#123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(savedBoard().lists.map((list) => list.id)).toEqual(['active', 'Ready for QA']);
    expect(savedBoard().lists[1]).toEqual({ id: 'Ready for QA', title: 'Ready for QA', color: '#123456', cards: [] });
    expect(savedBoard().lists[0].cards[0].title).toBe('Original title');
    expect(screen.queryByRole('dialog')).toBeNull();
    localStorage.clear();
  });
  it('inserts before the clicked column and offers recent colors', () => {
    rememberColumnColor('#abcdef');
    expect(getComputedStyle(screen.getByRole('navigation', { name: 'Kanban board navigation' })).position).not.toBe('sticky');
    const columnHeader = screen.getByText('Active').closest('[data-column-header]')!;
    const draggedCard = screen.getByLabelText('Work item Original title').closest('[data-dragging]')!;
    draggedCard.setAttribute('data-dragging', 'true');
    expect(getComputedStyle(columnHeader.closest('[data-column-id]')!).zIndex).toBe('100');
    draggedCard.setAttribute('data-dragging', 'false');
    expect(getComputedStyle(columnHeader).position).toBe('sticky');
    expect(getComputedStyle(columnHeader).top).toBe('-8px');
    fireEvent.contextMenu(screen.getByText('Active').closest('[data-column-header]')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Insert column…' }));
    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'Intend' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use #abcdef' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert column' }));
    expect(savedBoard().lists.map((list) => list.id)).toEqual(['Intend', 'active']);
    expect(savedBoard().lists[0].color).toBe('#abcdef');
    expect(savedBoard().lists[1].cards[0].id).toBe('card');
    localStorage.clear();
  });
  it('rejects duplicate column IDs or names and supports cancel and Escape without edits', () => {
    const open = () => fireEvent.click(screen.getByRole('button', { name: '+ Add column' }));
    open();
    expect((screen.getByRole('button', { name: 'Add column' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'ACTIVE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(screen.getByRole('alert').textContent).toContain('already exists');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    open();
    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'Unused' } });
    fireEvent.keyDown(screen.getByLabelText('Column name'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(postMessage.mock.calls.filter(([message]) => message.type === 'edit')).toHaveLength(0);
  });
  it('can create the first column in a valid empty board', async () => {
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'update', title: 'Empty', text: JSON.stringify({ ...board, lists: [] }) },
        })
      )
    );
    fireEvent.click(screen.getByRole('button', { name: '+ Add column' }));
    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'Inbox' } });
    fireEvent.keyDown(screen.getByLabelText('Column name'), { key: 'Enter' });
    expect(savedBoard().lists).toEqual([{ id: 'Inbox', title: 'Inbox', color: '#9ca3af', cards: [] }]);
    localStorage.clear();
  });
  it('applies a custom column color and recalls six distinct recent colors', () => {
    localStorage.clear();
    for (let i = 1; i <= 8; i++) rememberColumnColor(`#00000${i}`);
    rememberColumnColor('#000003');
    expect(recentColumnColors()).toEqual(['#000003', '#000008', '#000007', '#000006', '#000005', '#000004']);
    const open = () => {
      fireEvent.contextMenu(screen.getByText('Active').closest('[data-column-header]')!);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Change column color…' }));
    };
    open();
    expect(screen.getAllByRole('button', { name: /^Use #/ })).toHaveLength(6);
    fireEvent.change(screen.getByLabelText('Column color'), { target: { value: '#123456' } });
    expect(postMessage.mock.calls.filter(([message]) => message.type === 'edit')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(recentColumnColors()[0]).toBe('#000003');
    open();
    fireEvent.change(screen.getByLabelText('Column color'), { target: { value: '#123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(savedBoard().lists[0].color).toBe('#123456');
    expect(recentColumnColors()).toEqual(['#123456', '#000003', '#000008', '#000007', '#000006', '#000005']);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Use #000008' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(savedBoard().lists[0].color).toBe('#000008');
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(savedBoard().lists[0].color).toBeUndefined();
    localStorage.clear();
  });
  it('reorders columns from their header menus without moving their cards', async () => {
    const related = structuredClone(board);
    related.lists.push({ id: 'planned', title: 'Planned', cards: [] });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'update', title: 'Board', text: JSON.stringify(related) },
        })
      )
    );
    fireEvent.contextMenu(screen.getByText('Active').closest('[data-column-header]')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move column down' }));
    expect(savedBoard().lists.map((list) => list.id)).toEqual(['planned', 'active']);
    expect(savedBoard().lists[1].cards).toEqual(related.lists[0].cards);
    fireEvent.contextMenu(screen.getByText('Active').closest('[data-column-header]')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move column up' }));
    expect(savedBoard().lists.map((list) => list.id)).toEqual(['active', 'planned']);
  });
  it('selects and clears a parent from the context menu, persists it, and edits it in the expanded view', async () => {
    const related = structuredClone(board);
    related.lists.push({
      id: 'parents',
      title: 'Parents',
      cards: [{ ...related.lists[0].cards[0], id: 'parent', listId: 'parents', title: 'Parent story' }],
    });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(related) } })
      )
    );
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Set parent/ }));
    const field = screen.getByRole('combobox', { name: 'Parent work item' });
    expect([...field.querySelectorAll('option')].map((option) => option.value)).toEqual(['', 'parent']);
    fireEvent.change(field, { target: { value: 'parent' } });
    expect(savedBoard().lists[0].cards[0].parentId).toBe('parent');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Edit card' })).getByText('Relational', { selector: 'summary' })
    );
    expect((screen.getByRole('combobox', { name: 'Parent work item' }) as HTMLSelectElement).value).toBe('parent');
    fireEvent.change(screen.getByRole('combobox', { name: 'Parent work item' }), { target: { value: '' } });
    expect(savedBoard().lists[0].cards[0].parentId).toBeUndefined();
  });

  it('expands the parent column and scrolls the parent into the board viewport without opening its editor', async () => {
    const related = structuredClone(board);
    related.lists[0].cards[0].parentId = 'parent';
    related.lists.push({
      id: 'parents',
      title: 'Parents',
      cards: [
        { ...related.lists[0].cards[0], id: 'parent', parentId: undefined, listId: 'parents', title: 'Parent story' },
      ],
    });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(related) } })
      )
    );
    fireEvent.click(screen.getByText('Parents'));
    expect(screen.queryByLabelText('Work item Parent story')).toBeNull();
    const container = document.querySelector<HTMLElement>('[data-board-scroll-container]')!;
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, left: 0, right: 200, height: bottom - top, width: 200 }) as DOMRect;
    const geometry = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this === container) return rect(0, 200);
      if (this.dataset.storyId === 'parent') return rect(500 - container.scrollTop, 560 - container.scrollTop);
      return rect(0, 0);
    });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Parent story' }));
      expect(screen.getByLabelText('Work item Parent story')).toBeTruthy();
      expect(container.scrollTop).toBe(360);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(postMessage).toHaveBeenCalledWith({ type: 'set-collapse-state', collapsedLists: { parents: false } });
    } finally {
      geometry.mockRestore();
    }
  });

  it('reveals a child from its parent card, expanding the child column and scrolling it into view', async () => {
    const related = structuredClone(board);
    related.lists.push({
      id: 'children',
      title: 'Child column',
      color: '#0000ff',
      cards: [
        { ...related.lists[0].cards[0], id: 'child', parentId: 'card', listId: 'children', title: 'Child story' },
      ],
    });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(related) } })
      )
    );
    fireEvent.click(document.querySelector('[data-column-id="children"] [data-column-header]')!);
    expect(screen.queryByLabelText('Work item Child story')).toBeNull();
    const container = document.querySelector<HTMLElement>('[data-board-scroll-container]')!;
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, left: 0, right: 200, height: bottom - top, width: 200 }) as DOMRect;
    const geometry = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this === container) return rect(0, 200);
      if (this.dataset.storyId === 'child') return rect(500 - container.scrollTop, 560 - container.scrollTop);
      return rect(0, 0);
    });
    try {
      fireEvent.click(within(screen.getByLabelText('Work item Original title')).getByText('Children (1)'));
      fireEvent.click(screen.getByRole('button', { name: 'Child story' }));
      expect(screen.getByLabelText('Work item Child story')).toBeTruthy();
      expect(container.scrollTop).toBe(360);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(postMessage).toHaveBeenCalledWith({ type: 'set-collapse-state', collapsedLists: { children: false } });
      fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
      const editor = screen.getByRole('dialog', { name: 'Edit card' });
      fireEvent.click(within(editor).getByText('Relational', { selector: 'summary' }));
      fireEvent.click(within(editor).getByText('Children (1)'));
      fireEvent.click(within(editor).getByRole('button', { name: 'Child story' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByLabelText('Work item Child story')).toBeTruthy();
      expect(
        screen.getByRole('progressbar', { name: 'Column progress for Child story' }).getAttribute('aria-valuenow')
      ).toBe('100');
    } finally {
      geometry.mockRestore();
    }
  });

  it('converts an eligible work item into a task on its parent and disables conversion for plain unparented items', async () => {
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    expect((screen.getByRole('menuitem', { name: 'Convert to task' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    const related = structuredClone(board);
    related.lists[0].cards.push({
      ...related.lists[0].cards[0],
      id: 'child',
      title: 'Child to convert',
      parentId: 'card',
    });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(related) } })
      )
    );
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    expect((screen.getByRole('menuitem', { name: 'Convert to task' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.contextMenu(screen.getByLabelText('Work item Child to convert'));
    expect((screen.getByRole('menuitem', { name: 'Convert to task' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Convert to task' }));
    expect(savedBoard().lists[0].cards).toHaveLength(1);
    expect(savedBoard().lists[0].cards[0].checkboxes).toMatchObject([{ title: 'Child to convert', checked: true }]);
  });

  it('deletes the selected checklist task through its context menu without deleting the card', async () => {
    const tasksBoard = structuredClone(board);
    tasksBoard.lists[0].cards[0].checkboxes = [
      { id: 'remove', title: 'Remove this task', checked: false },
      { id: 'keep', title: 'Keep this task', checked: true },
    ];
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(tasksBoard) } })
      )
    );
    fireEvent.contextMenu(within(screen.getByLabelText('Work item Original title')).getByText('Remove this task'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete task' }));
    expect(savedBoard().lists[0].cards).toHaveLength(1);
    expect(savedBoard().lists[0].cards[0].checkboxes.map((task) => task.id)).toEqual(['keep']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('collapses all Board columns from its section toolbar action and persists the state', () => {
    act(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'collapse-all-columns' } })));
    expect(screen.queryByLabelText('Work item Original title')).toBeNull();
    expect(postMessage).toHaveBeenCalledWith({ type: 'set-collapse-state', collapsedLists: { active: true } });
  });

  it('shows and saves card checklist tasks without opening the editor', async () => {
    const tasksBoard = structuredClone(board);
    tasksBoard.lists[0].cards[0].checkboxes = [
      { id: 'done', title: 'Finished task', checked: true },
      { id: 'first', title: 'First pending task', checked: false },
      { id: 'second', title: 'Second pending task', checked: false },
    ];
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', text: JSON.stringify(tasksBoard), title: 'Board' } })
      )
    );
    const checklist = within(screen.getByRole('list', { name: 'Tasks for Original title' }));
    expect(checklist.getAllByRole('checkbox').map((input) => input.getAttribute('aria-label'))).toEqual([
      'Complete First pending task',
      'Complete Second pending task',
      'Complete Finished task',
    ]);
    postMessage.mockClear();
    fireEvent.click(checklist.getByRole('checkbox', { name: 'Complete First pending task' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'queue-task-update', taskId: 'first', fields: { checked: true } }));
    expect(checklist.getAllByRole('checkbox').map((input) => input.getAttribute('aria-label'))).toEqual([
      'Complete Second pending task',
      'Complete Finished task',
      'Complete First pending task',
    ]);
    fireEvent.click(checklist.getByRole('checkbox', { name: 'Complete Finished task' }));
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'queue-task-update', taskId: 'done', fields: { checked: false } }));
  });

  it('keeps rapid checkbox changes visible when an older board update arrives', async () => {
    const tasksBoard = structuredClone(board);
    tasksBoard.lists[0].cards[0].checkboxes = [
      { id: 'one', title: 'One', checked: true },
      { id: 'two', title: 'Two', checked: true },
    ];
    await act(async () => window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'update', text: JSON.stringify(tasksBoard), title: 'Board' },
    })));
    const checklist = within(screen.getByRole('list', { name: 'Tasks for Original title' }));
    fireEvent.click(checklist.getByRole('checkbox', { name: 'Complete One' }));
    fireEvent.click(checklist.getByRole('checkbox', { name: 'Complete Two' }));
    const queued = postMessage.mock.calls.map(([message]) => message).filter((message) => message.type === 'queue-task-update');
    expect(queued.slice(-2).map((message) => message.fields.checked)).toEqual([false, false]);
    await act(async () => window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'update', text: JSON.stringify(tasksBoard), title: 'Board' },
    })));
    expect((checklist.getByRole('checkbox', { name: 'Complete One' }) as HTMLInputElement).checked).toBe(false);
    expect((checklist.getByRole('checkbox', { name: 'Complete Two' }) as HTMLInputElement).checked).toBe(false);
    await act(async () => window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'task-updates-result', requestIds: queued.map((message) => message.requestId), success: true },
    })));
  });

  it('opens archived work items from catalog navigation with task checkboxes disabled', async () => {
    const archived = structuredClone(board);
    archived.archive.cards = archived.lists[0].cards;
    archived.lists[0].cards = [];
    archived.archive.cards[0].checkboxes = [{ id: 'task', title: 'Archived task', checked: false }];
    const navigation: BoardNavigation = {
      mode: 'master',
      boardId: 'file:///master.kanban',
      rootBoardId: 'file:///master.kanban',
      rootLabel: 'Master',
      rootPath: '/',
      boards: [{ id: 'file:///master.kanban', relativePath: 'master.kanban', exists: true }],
      workspaceRoots: [],
      workspaceRootId: '',
      masterConfigured: true,
      collapsedLists: {},
    };
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'update', text: JSON.stringify(archived), title: 'Master', navigation },
        })
      );
    });
    expect((screen.getByRole('checkbox', { name: 'Complete Archived task' }) as HTMLInputElement).disabled).toBe(true);
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'update',
            text: JSON.stringify(archived),
            title: 'Master',
            navigation,
            openCard: { listId: 'active', cardId: 'card', archived: true },
          },
        })
      );
    });
    expect(screen.getByRole('dialog').textContent).toContain('Original title');
    expect(screen.getByRole('dialog').textContent).toContain('Original description');
    const editor = screen.getByRole('dialog');
    fireEvent.click(within(editor).getByText('Time', { selector: 'summary' }));
    expect((within(editor).getByLabelText('Due date') as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(within(editor).getByText('Work item history (0)'));
    expect(within(editor).getByText('Work item history (0)').closest('details')!.open).toBe(true);
    fireEvent.click(within(editor).getByText('Fields', { selector: 'summary' }));
    expect((within(editor).getByLabelText('Priority') as HTMLInputElement).matches(':disabled')).toBe(true);
  });

  it.each(['board', 'tasks'] as const)(
    'renders only the native %s view without duplicate section headers',
    async (section) => {
      cleanup();
      Object.assign(window, { codeKanbanSection: section });
      render(
        <Provider>
          <MemoryRouter initialEntries={['/sidebar']}>
            <App />
          </MemoryRouter>
        </Provider>
      );
      await load();
      expect(screen.queryByRole('button', { name: '- Board' })).toBeNull();
      expect(screen.queryByRole('button', { name: '- Tasks' })).toBeNull();
      if (section === 'board') {
        expect(screen.getByLabelText('Work item Original title')).toBeTruthy();
        expect(screen.getByLabelText('Search board work items')).toBeTruthy();
        expect(screen.queryByLabelText('Search cached boards')).toBeNull();
        expect(document.querySelector('#tasks-section')).toBeNull();
      } else {
        expect(screen.getByRole('searchbox')).toBeTruthy();
        expect(document.querySelector('#board-section')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Workspace' })).toBeNull();
      }
    }
  );

  it('reveals the flashed story and uses the column header when the column is collapsed', async () => {
    const container = document.querySelector<HTMLElement>('[data-board-scroll-container]')!;
    const rect = (top: number, bottom: number) =>
      ({
        top,
        bottom,
        left: 0,
        right: 200,
        height: bottom - top,
        width: 200,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
    const geometry = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this === container) return rect(0, 200);
      if (this.hasAttribute('data-story-id')) return rect(500 - container.scrollTop, 560 - container.scrollTop);
      if (this.hasAttribute('data-column-header')) return rect(400 - container.scrollTop, 430 - container.scrollTop);
      return rect(0, 0);
    });
    const update = async () =>
      act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: {
              type: 'update',
              text: JSON.stringify(board),
              title: 'Board',
              flashCard: { listId: 'active', cardId: 'card', archived: false },
            },
          })
        );
      });
    try {
      await update();
      expect(container.scrollTop).toBe(360);
      await update();
      expect(container.scrollTop).toBe(360);
      fireEvent.click(screen.getByText('Active'));
      container.scrollTop = 0;
      await update();
      expect(container.scrollTop).toBe(230);
      expect(document.querySelector('[data-story-id="card"]')).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      geometry.mockRestore();
    }
  });

  it('flashes the owning story and column for repeated task navigation on the active board', async () => {
    const target = { listId: 'active', cardId: 'card', archived: false };
    const update = async () =>
      act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: 'update', text: JSON.stringify(board), title: 'Board', flashCard: target },
          })
        );
      });
    await update();
    const column = document.querySelector('[data-column-id="active"]')!;
    const story = document.querySelector('[data-story-id="card"]')!;
    const first = story.getAttribute('data-flash');
    expect(first).toBeTruthy();
    expect(column.getAttribute('data-flash')).toBe(first);
    expect(screen.queryByRole('dialog')).toBeNull();
    await update();
    expect(story.getAttribute('data-flash')).not.toBe(first);
    expect(column.getAttribute('data-flash')).toBe(story.getAttribute('data-flash'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Board collapsed while task text navigates and checkbox only toggles completion', async () => {
    const taskBoard = structuredClone(board);
    taskBoard.lists[0].cards[0].checkboxes = [{ id: 'task', title: 'Do the thing', checked: false }];
    taskBoard.lists[0].cards[0].comments = [{ id: 'comment', comment: 'Hidden search phrase' }];
    const navigation: BoardNavigation = {
      mode: 'workspace',
      boardId: 'file:///root.kanban',
      rootBoardId: 'file:///root.kanban',
      rootLabel: 'Root',
      rootPath: '/',
      boards: [{ id: 'file:///root.kanban', relativePath: '.todo.kanban', exists: true }],
      workspaceRoots: [],
      workspaceRootId: '',
      masterConfigured: false,
      collapsedLists: {},
      catalogBoardCount: 1,
    };
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'update', text: JSON.stringify(taskBoard), title: 'Root', navigation },
        })
      );
    });
    fireEvent.click(screen.getByRole('button', { name: '- Board' }));
    expect(screen.getByRole('button', { name: '+ Board' }).getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByText('Search, filters and sorting'));
    fireEvent.change(screen.getByLabelText('Search cached boards'), { target: { value: 'Hidden search' } });
    expect(screen.getByLabelText('Search results').textContent).toContain('Original title');
    fireEvent.click(
      within(document.querySelector('#tasks-section') as HTMLElement).getByRole('checkbox', {
        name: 'Complete Do the thing',
      })
    );
    expect(postMessage.mock.calls.at(-1)![0]).toMatchObject({
      type: 'queue-task-update',
      taskId: 'task',
      fields: { checked: true },
    });
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'update', text: JSON.stringify(taskBoard), title: 'Root', navigation },
        })
      );
    });
    fireEvent.click(screen.getByRole('button', { name: 'Do the thing' }));
    expect(postMessage.mock.calls.at(-1)![0]).toMatchObject({
      type: 'open-work-item',
      cardId: 'card',
      listId: 'active',
      navigateOnly: true,
    });
    const nextNavigation = { ...navigation, boardId: 'file:///nested.kanban' };
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'update',
            text: JSON.stringify(taskBoard),
            title: 'Nested',
            navigation: nextNavigation,
            flashCard: { listId: 'active', cardId: 'card', archived: false },
          },
        })
      );
    });
    expect(screen.getByRole('button', { name: '+ Board' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: '+ Board' }).getAttribute('data-flash')).toBe('true');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('saves and reloads a reminder configured within a sidebar work item', async () => {
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Edit card' })).getByText('Time', { selector: 'summary' })
    );
    const controls = within(screen.getByRole('region', { name: 'Reminders' }));
    const earliest = Date.now() + 30 * 60000;
    fireEvent.click(controls.getByRole('button', { name: 'Add reminder' }));
    const saved = savedBoard();
    const reminder = saved.lists[0].cards[0].reminders![0];
    expect(Date.parse(reminder.at)).toBeGreaterThanOrEqual(earliest);
    expect(reminder.kind).toBe('duration');
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'update', title: 'Board', text: JSON.stringify(saved) } })
      );
    });
    expect(controls.getByRole('button', { name: 'Remove reminder 1' })).toBeTruthy();
    fireEvent.click(controls.getByRole('button', { name: 'Remove reminder 1' }));
    expect(savedBoard().lists[0].cards[0].reminders).toEqual([]);
  });

  it('edits a card in the sidebar and returns there after closing and reloading', async () => {
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit card' });
    expect(within(editor).queryByText('Info', { selector: 'summary' })).toBeNull();
    expect(within(editor).getByText('Original description')).toBeTruthy();
    fireEvent.click(within(editor).getByRole('button', { name: 'Edit title' }));
    const title = within(editor).getByPlaceholderText('Enter list title');
    fireEvent.change(title, { target: { value: 'Updated title' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    fireEvent.click(within(editor).getByText('Original description'));
    const description = within(editor).getByPlaceholderText('Enter description');
    fireEvent.change(description, { target: { value: 'Updated description' } });
    fireEvent.blur(description);
    expect(savedBoard().lists[0].cards[0]).toMatchObject({
      title: 'Updated title',
      description: 'Updated description',
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Close card editor' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByLabelText('Work item Updated title')).toBeTruthy();
    const saved = JSON.stringify(savedBoard());
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'update', title: '.todo', text: saved } }));
    });
    expect(screen.getByLabelText('Work item Updated title')).toBeTruthy();
  });

  it('requires confirmation, supports cancel and Escape, and persists deletion', () => {
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(postMessage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel' }));
    expect(screen.getByLabelText('Work item Original title')).toBeTruthy();
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Cancel' }), { key: 'Escape' });
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Confirm delete Original title' }));
    expect(screen.queryByLabelText('Work item Original title')).toBeNull();
    expect(savedBoard()).toEqual({ ...board, lists: [{ ...board.lists[0], cards: [] }] });
  });

  it('opens the editor from the card body and keeps the drag handle', () => {
    expect(document.querySelector('[data-rbd-drag-handle-draggable-id="card"]')).not.toBeNull();
    fireEvent.click(screen.getByText('Original title'));
    expect(screen.getByRole('dialog', { name: 'Edit card' })).toBeTruthy();
  });

  it('navigates with breadcrumbs, blocks edits while switching, and dismisses the old card editor', async () => {
    const rootId = 'file:///workspace/.todo.kanban';
    const nestedId = 'file:///workspace/team/project/tasks.kanban';
    const navigation: BoardNavigation = {
      mode: 'workspace',
      boardId: rootId,
      rootBoardId: rootId,
      rootLabel: 'Workspace Root',
      workspaceBoardId: rootId,
      masterBoardId: 'file:///master/main.kanban',
      columnCounts: { [rootId]: [3, 4] },
      columnColors: { [rootId]: ['#ff0000', '#0000ff'] },
      rootPath: '/workspace',
      boards: [
        { id: rootId, relativePath: '.todo.kanban', exists: true },
        { id: nestedId, relativePath: 'team/project/tasks.kanban', exists: true },
      ],
      workspaceRoots: [],
      workspaceRootId: '',
      masterConfigured: true,
      collapsedLists: {},
    };
    const update = async (next: BoardNavigation) => {
      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: 'update', text: JSON.stringify(board), title: 'Board', navigation: next },
          })
        );
      });
    };
    await update(navigation);
    const count = within(screen.getByRole('button', { name: 'View Workspace board' })).getByText('3').parentElement!;
    expect(count.textContent).toBe('3/4 of 7');
    expect((within(count).getByText('3') as HTMLElement).style.color).toBe('rgb(255, 0, 0)');
    expect((within(count).getByText('4') as HTMLElement).style.color).toBe('rgb(0, 0, 255)');
    expect(count.style.color).toBe('');
    delete navigation.columnCounts;
    delete navigation.columnColors;
    await update(navigation);
    for (const [label, id] of [
      ['View Workspace board', rootId],
      ['View Master board', 'file:///master/main.kanban'],
      ['Workspace Root', rootId],
    ]) {
      fireEvent.contextMenu(screen.getByRole('button', { name: label }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Open JSON' }));
      expect(postMessage).toHaveBeenLastCalledWith({ type: 'open-board-json', targetId: id });
    }
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Workspace Root' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reset to default' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'reset-board-default', targetId: rootId });
    fireEvent.contextMenu(screen.getByRole('button', { name: 'Workspace Root' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Apply to default' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'apply-board-default', targetId: rootId });
    fireEvent.click(screen.getByRole('button', { name: 'Workspace Root' }));
    expect(screen.getByRole('menu', { name: 'Boards under Workspace Root' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'team/project/tasks.kanban' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'select-board', targetId: nestedId });
    expect(screen.getByLabelText('Work item Original title').closest('fieldset')!.disabled).toBe(true);
    await update({ ...navigation, boardId: nestedId });
    expect(screen.getByRole('button', { name: 'team/project / tasks.kanban' })).toBeTruthy();
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByRole('menuitem', { name: 'Confirm delete Original title' })).toBeTruthy();
    await update(navigation);
    expect(screen.queryByRole('menuitem', { name: 'Confirm delete Original title' })).toBeNull();
    fireEvent.contextMenu(screen.getByLabelText('Work item Original title'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    postMessage.mockClear();
    await update({
      ...navigation,
      mode: 'master',
      boardId: 'file:///master/main.kanban',
      rootBoardId: 'file:///master/main.kanban',
      rootLabel: 'Master Root',
      boards: [{ id: 'file:///master/main.kanban', relativePath: 'main.kanban', exists: true }],
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'View Master board' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Master Root' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /Boards under/ })).toBeNull();
    expect(postMessage.mock.calls.filter(([message]) => message.type === 'edit')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'View Workspace board' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'switch-board-mode', mode: 'workspace' });
  });

  it('keeps navigation available for a missing board and offers explicit creation', async () => {
    const id = 'file:///master/new.kanban';
    const navigation: BoardNavigation = {
      mode: 'master',
      boardId: id,
      rootBoardId: id,
      rootLabel: 'Master Root',
      rootPath: '/master',
      boards: [{ id, relativePath: 'new.kanban', exists: false }],
      workspaceRoots: [],
      workspaceRootId: '',
      masterConfigured: true,
      collapsedLists: {},
    };
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'update',
            title: 'new',
            navigation,
            text: JSON.stringify({ lists: [], archive: { lists: [], cards: [] }, settings: { labels: [] } }),
          },
        })
      );
    });
    expect(screen.getByRole('navigation', { name: 'Kanban board navigation' })).toBeTruthy();
    expect(screen.queryByLabelText('Work item Original title')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create board' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'create-todo-kanban' });
  });
});
