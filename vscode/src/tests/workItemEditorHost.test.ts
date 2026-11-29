vi.mock('node:fs/promises', () => ({ appendFile: vi.fn(async () => undefined) }));
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KanbanEditorProvider } from '../kanbanEditor';
import { buildInitialKanban } from '../buildInitialKanban';
import * as mock from './vscodeMock';

vi.mock('../webviewHtml', () => ({ buildWebviewHtml: () => '', readSidebarSettings: () => ({}) }));

describe('editor work item actions', () => {
  const source = mock.Uri.parse('file:///workspace/source.kanban');
  const destination = mock.Uri.parse('file:///workspace/other.kanban');
  beforeEach(() => {
    vi.clearAllMocks();
    mock.files.clear();
    mock.save.mockResolvedValue(true);
    mock.window.showQuickPick.mockResolvedValue(undefined);
  });
  const setup = async () => {
    const board = buildInitialKanban(['Doing']);
    board.lists[0].id = 'doing';
    board.lists[0].cards.push({
      id: 'card',
      listId: 'doing',
      title: 'Original',
      description: '',
      dueDate: undefined,
      labels: [],
      checkboxes: [],
      comments: [],
    });
    mock.files.set(source.toString(), JSON.stringify(board));
    mock.files.set(destination.toString(), JSON.stringify(buildInitialKanban(['Inbox'])));
    const doc = await mock.workspace.openTextDocument(source);
    const panel = mock.window.createWebviewPanel();
    const provider = new KanbanEditorProvider({ extensionUri: mock.Uri.file('/extension'), workspaceState: { get: () => undefined, update: async () => undefined } } as never);
    await provider.resolveCustomTextEditor(doc as never, panel as never, {} as never);
    return { board, panel, send: panel.webview.onDidReceiveMessage.mock.calls[0][0] };
  };
  it('opens the configured new ADO story page from the work item editor', async () => {
    const { send } = await setup();
    mock.configuration['code-kanban.new-ado-user-story-url'] = 'https://example.com/new-story';
    await send({ type: 'new-ado-user-story', cardId: 'card', listId: 'doing' });
    expect(mock.env.openExternal).toHaveBeenCalledWith(mock.Uri.parse('https://example.com/new-story'));
  });
  it('uses the host clipboard for SM values', async () => {
    const { send } = await setup();
    await send({ type: 'copy-work-item-reference', value: 'RITM8176321' });
    expect(mock.env.clipboard.writeText).toHaveBeenCalledWith('RITM8176321');
  });
  it('finishes saving a field edit before moving and reports completion', async () => {
    const { board, panel, send } = await setup();
    Object.assign(board.lists[0].cards[0], { smItem: 'RITM8176321', adoWorkItem: 123671 });
    mock.window.showQuickPick.mockResolvedValueOnce({ label: 'Other', uri: destination } as never);
    const edit = send({ type: 'edit', kanban: board });
    const move = send({ type: 'move-work-item', listId: 'doing', cardId: 'card' });
    await Promise.all([edit, move]);
    expect(JSON.parse(mock.files.get(source.toString())!).lists[0].cards).toHaveLength(0);
    expect(JSON.parse(mock.files.get(destination.toString())!).lists[0].cards[0]).toMatchObject({
      smItem: 'RITM8176321',
      adoWorkItem: 123671,
    });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: 'work-item-moved' });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: 'work-item-move-finished' });
  });
  it('flushes pending task changes before moving a story to another board', async () => {
    const { board, send } = await setup();
    board.lists[0].cards[0].checkboxes = [
      { id: 'one', title: 'One', checked: true },
      { id: 'two', title: 'Two', checked: true },
    ];
    mock.files.set(source.toString(), JSON.stringify(board));
    await send({ type: 'queue-task-update', requestId: 'one', listId: 'doing', cardId: 'card', taskId: 'one', fields: { checked: false } });
    await send({ type: 'queue-task-update', requestId: 'two', listId: 'doing', cardId: 'card', taskId: 'two', fields: { checked: false } });
    expect(JSON.parse(mock.files.get(source.toString())!).lists[0].cards[0].checkboxes.every((task: { checked: boolean }) => task.checked)).toBe(true);
    mock.window.showQuickPick.mockResolvedValueOnce({ label: 'Other', uri: destination } as never);
    await send({ type: 'move-work-item', listId: 'doing', cardId: 'card' });
    expect(JSON.parse(mock.files.get(destination.toString())!).lists[0].cards[0].checkboxes.map((task: { checked: boolean }) => task.checked)).toEqual([false, false]);
  });
  it('reports cancellation so the move button can be enabled again', async () => {
    const { panel, send } = await setup();
    await send({ type: 'move-work-item', listId: 'doing', cardId: 'card' });
    expect(panel.webview.postMessage).toHaveBeenCalledWith({ type: 'work-item-move-finished' });
    expect(panel.webview.postMessage).not.toHaveBeenCalledWith({ type: 'work-item-moved' });
  });
});
