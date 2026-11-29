import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WindowTitleController, soleWorkItemTitle } from '../windowTitle';
import { buildInitialKanban } from '../buildInitialKanban';
import * as mock from './vscodeMock';

const id = 'file:///workspace/.todo.kanban';
const boardWith = (titles: string[] = ['Implement networking']) => {
  const board = buildInitialKanban(['Active']);
  board.lists[0].cards = titles.map((title, index) => ({
    id: String(index),
    listId: board.lists[0].id,
    title,
    description: '',
    dueDate: undefined,
    labels: [],
    checkboxes: [],
    comments: [],
  }));
  return board;
};

describe('workspace work-item window title', () => {
  let controller: WindowTitleController;
  let context: ConstructorParameters<typeof WindowTitleController>[0];
  let state: Map<string, unknown>;
  let workspaceTitle: string | undefined;
  let globalTitle: string;
  let column: string;
  let update: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    state = new Map();
    workspaceTitle = undefined;
    globalTitle = '${activeEditorShort} - ${rootName}';
    column = 'Active';
    mock.workspace.workspaceFolders = [{ uri: mock.Uri.parse('file:///workspace'), name: 'Workspace' }];
    mock.files.set(id, JSON.stringify(boardWith()));
    update = vi.fn(async (_key: string, value: string | undefined, target: number) => {
      expect(target).toBe(mock.ConfigurationTarget.Workspace);
      workspaceTitle = value;
    });
    vi.spyOn(mock.workspace, 'getConfiguration').mockImplementation(((section?: string) =>
      section === 'window'
        ? {
            inspect: () => ({
              workspaceValue: workspaceTitle,
              globalValue: globalTitle,
              defaultValue: 'default title',
            }),
            update,
          }
        : { get: (key: string) => (key === 'code-kanban.window-title-bar-column' ? column : undefined) }) as never);
    context = {
      workspaceState: {
        get: (key: string) => state.get(key),
        update: async (key: string, value: unknown) => {
          if (value === undefined) state.delete(key);
          else state.set(key, value);
        },
      },
    } as never;
    controller = new WindowTitleController(context, mock.workspace.createFileSystemWatcher() as never);
  });
  afterEach(async () => {
    await controller.dispose();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('prepends the sole card without losing VS Code placeholders and restores inherited configuration', async () => {
    await controller.refresh();
    expect(workspaceTitle).toBe('Implement networking — ${activeEditorShort} - ${rootName}');
    expect(update).toHaveBeenCalledTimes(1);
    await controller.refresh();
    expect(update).toHaveBeenCalledTimes(1);
    column = '';
    await controller.refresh();
    expect(workspaceTitle).toBeUndefined();
    expect(state.size).toBe(0);
  });
  it('restores an explicit workspace title when the column gains multiple cards', async () => {
    workspaceTitle = 'Custom ${rootName}';
    await controller.refresh();
    mock.files.set(id, JSON.stringify(boardWith(['One', 'Two'])));
    await controller.refresh();
    expect(workspaceTitle).toBe('Custom ${rootName}');
  });
  it.each(['missing', 'invalid', 'empty', 'wrong-column'])('clears stale titles for a %s board', async (mode) => {
    await controller.refresh();
    if (mode === 'missing') mock.files.delete(id);
    else if (mode === 'invalid') mock.files.set(id, 'not json');
    else if (mode === 'empty') mock.files.set(id, JSON.stringify(boardWith([])));
    else column = 'In Progress';
    await controller.refresh();
    expect(workspaceTitle).toBeUndefined();
  });
  it('does nothing when disabled and reads only the workspace root board when enabled', async () => {
    column = '';
    await controller.refresh();
    expect(update).not.toHaveBeenCalled();
    mock.workspace.fs.readFile.mockClear();
    column = 'Active';
    await controller.refresh();
    expect(mock.workspace.fs.readFile.mock.calls.map(([uri]) => uri.toString())).toEqual([id]);
  });
  it('recovers persisted ownership after reload without duplicating the prefix', async () => {
    state.set('code-kanban.window-title-owner', { base: 'Custom', applied: 'Old item — Custom' });
    workspaceTitle = 'Old item — Custom';
    await controller.refresh();
    expect(workspaceTitle).toBe('Implement networking — Custom');
    await controller.dispose();
    expect(workspaceTitle).toBe('Custom');
  });
  it('preserves manual workspace title edits and responds to changed inherited formats', async () => {
    await controller.refresh();
    globalTitle = 'New ${rootName}';
    await controller.refresh();
    expect(workspaceTitle).toBe('Implement networking — New ${rootName}');
    workspaceTitle = 'Manual ${appName}';
    await controller.refresh();
    expect(workspaceTitle).toBe('Implement networking — Manual ${appName}');
    column = '';
    await controller.refresh();
    expect(workspaceTitle).toBe('Manual ${appName}');
  });
  it('updates after a root board document change but ignores nested/master changes', async () => {
    vi.useFakeTimers();
    await controller.refresh();
    update.mockClear();
    const listener = mock.workspace.onDidChangeTextDocument.mock.calls.at(-1)![0] as unknown as (event: {
      document: { uri: mock.Uri };
    }) => void;
    mock.files.set(id, JSON.stringify(boardWith(['New work'])));
    listener({ document: { uri: mock.Uri.parse('file:///master/.todo.kanban') } });
    await vi.advanceTimersByTimeAsync(120);
    expect(update).not.toHaveBeenCalled();
    listener({ document: { uri: mock.Uri.parse(id) } });
    await vi.advanceTimersByTimeAsync(120);
    expect(workspaceTitle).toBe('New work — ${activeEditorShort} - ${rootName}');
  });
  it('does not overwrite a manual title when disposed', async () => {
    await controller.refresh();
    workspaceTitle = 'User edited';
    await controller.dispose();
    expect(workspaceTitle).toBe('User edited');
  });
});

describe('sole column work-item selection', () => {
  it('matches trimmed case-insensitive column names and requires a unique match', () => {
    const board = boardWith();
    expect(soleWorkItemTitle(board, ' active ')).toBe('Implement networking');
    board.lists.push({ ...board.lists[0], id: 'duplicate' });
    expect(soleWorkItemTitle(board, 'Active')).toBeUndefined();
  });
  it('normalizes whitespace and prevents work-item text from injecting title placeholders', () => {
    expect(soleWorkItemTitle(boardWith(['Fix\n ${rootName}']), 'Active')).toBe('Fix $ {rootName}');
    expect(soleWorkItemTitle(boardWith(['  ']), 'Active')).toBeUndefined();
  });
});
