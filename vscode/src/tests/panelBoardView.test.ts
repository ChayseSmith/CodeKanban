vi.mock('node:fs/promises', () => ({ appendFile: vi.fn(async () => undefined) }));
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendFile } from 'node:fs/promises';
import { masterActionLog } from '../actionLog';
import { PanelBoardViewProvider } from '../panelBoardView';
import { type BoardNavigation } from '../boardNavigation';
import { buildInitialKanban } from '../buildInitialKanban';
import { moveCardAcrossList } from '../kanban/models/kanban';
import * as mock from './vscodeMock';

vi.mock('../webviewHtml', () => ({ buildWebviewHtml: () => '', readSidebarSettings: () => ({}) }));
vi.mock('../ensureGitignoreEntry', () => ({ ensureGitignoreEntry: vi.fn() }));
const { promptBookmark } = vi.hoisted(() => ({ promptBookmark: vi.fn() }));
vi.mock('../bookmarkDialog', () => ({ promptWorkItemBookmark: promptBookmark }));
const workspaceId = 'file:///workspace/.todo.kanban';
const nestedId = 'file:///workspace/team/tasks.kanban';
const masterId = 'file:///master/master.kanban';
const text = JSON.stringify(buildInitialKanban(['To Do']));
type Message = { type: string; [key: string]: unknown };

describe('sidebar board files', () => {
  let provider: PanelBoardViewProvider;
  let receive: (message: Message) => Promise<void>;
  let subscriptions: Array<{ dispose: () => void }>;
  let state: Map<string, unknown>;
  let stateReads: string[];
  let postMessage: ReturnType<typeof vi.fn>;
  const latest = (): { navigation: BoardNavigation; text: string } => postMessage.mock.calls.at(-1)![0];
  const send = (message: Message) => receive(message);

  beforeEach(async () => {
    vi.clearAllMocks();
    mock.files.clear();
    mock.directories.clear();
    for (const key of Object.keys(mock.configuration)) delete mock.configuration[key];
    mock.configuration['code-kanban.default-lists'] = ['To Do'];
    mock.configuration['code-kanban.master-board'] = masterId;
    mock.workspace.workspaceFolders = [{ uri: mock.Uri.parse('file:///workspace'), name: 'Workspace' }];
    mock.directories.set('file:///workspace', [
      ['.todo.kanban', 1],
      ['team', 2],
      ['node_modules', 2],
      ['linked', 66],
    ]);
    mock.directories.set('file:///workspace/team', [['tasks.kanban', 1]]);
    mock.directories.set('file:///workspace/node_modules', [['hidden.kanban', 1]]);
    mock.directories.set('file:///master', [
      ['master.kanban', 1],
      ['sub', 2],
    ]);
    mock.directories.set('file:///master/sub', [['child.kanban', 1]]);
    for (const id of [workspaceId, nestedId, masterId, 'file:///master/sub/child.kanban']) mock.files.set(id, text);
    mock.window.showSaveDialog.mockResolvedValue(undefined);
    mock.window.showQuickPick.mockResolvedValue(undefined);
    mock.window.showOpenDialog.mockResolvedValue(undefined);
    mock.window.showInformationMessage.mockResolvedValue(undefined);
    mock.save.mockResolvedValue(true);
    subscriptions = [];
    state = new Map<string, unknown>();
    stateReads = [];
    const context = {
      extensionUri: mock.Uri.parse('file:///extension'),
      subscriptions,
      workspaceState: {
        get: (key: string) => {
          stateReads.push(key);
          return state.get(key);
        },
        update: async (key: string, value: unknown) => {
          state.set(key, structuredClone(value));
        },
      },
    };
    provider = new PanelBoardViewProvider(context as never, mock.workspace.createFileSystemWatcher() as never);
    postMessage = vi.fn(async () => true);
    provider.resolveWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: {
        options: {},
        html: '',
        postMessage,
        onDidReceiveMessage: (handler: typeof receive) => {
          receive = handler;
        },
      },
    } as never);
    await send({ type: 'load' });
  });
  afterEach(() => {
    vi.useRealTimers();
    for (const subscription of subscriptions) subscription.dispose();
  });

  it('exports the audit entries supplied by the view to the selected file', async () => {
    const destination = mock.Uri.parse('file:///workspace/audit.csv');
    mock.window.showSaveDialog.mockResolvedValueOnce(destination);
    const entries = [{ id: 'event', at: '2026-11-12T12:00:00Z', boardId: workspaceId, boardLabel: 'Team', column: 'Done', action: 'Changed' }];
    await send({ type: 'export-audit', format: 'csv', entries });
    expect(mock.files.get(destination.toString())).toContain('event,2026-11-12T12:00:00Z');
    expect(mock.window.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({ filters: { 'CSV files': ['csv'] } }));
  });

  it('publishes the board before prompting and ignores stale or duplicate render acknowledgments', async () => {
    mock.configuration['code-kanban.default-lists'] = ['New default'];
    mock.window.showInformationMessage.mockClear();
    await send({ type: 'load' });
    expect(latest().text).toBe(text);
    expect(postMessage.mock.calls.at(-1)![0].checkDefaultLayout).toBe(true);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
    await send({ type: 'board-rendered', boardId: nestedId });
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
    mock.window.showInformationMessage.mockResolvedValueOnce('No');
    await send({ type: 'board-rendered', boardId: workspaceId });
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mock.files.get(workspaceId)!).settings.skipDefaultLayoutPrompt).toBe(true);
    expect(postMessage.mock.calls.at(-1)![0].checkDefaultLayout).toBe(false);
    await send({ type: 'board-rendered', boardId: workspaceId });
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
  it('opens the configured new ADO story page from the Board toolbar', async () => {
    mock.configuration['code-kanban.new-ado-user-story-url'] = 'https://example.com/new-story';
    await provider.newAdoUserStory();
    expect(mock.env.openExternal).toHaveBeenCalledWith(mock.Uri.parse('https://example.com/new-story'));
  });
  it('opens the configured new ADO story page from the sidebar work item view', async () => {
    mock.configuration['code-kanban.new-ado-user-story-url'] = 'https://example.com/new-story';
    await send({ type: 'new-ado-user-story', cardId: 'card' });
    expect(mock.env.openExternal).toHaveBeenCalledWith(mock.Uri.parse('https://example.com/new-story'));
  });
  it('applies a board layout to the default without copying work items or modifying the source', async () => {
    const board = buildInitialKanban(['Planned', 'Intend']);
    board.lists[0].color = '#123456';
    board.lists[0].cards.push({
      id: 'story',
      listId: board.lists[0].id,
      title: 'Story',
      description: '',
      labels: [],
      comments: [],
      checkboxes: [],
    });
    board.archive.cards = [...board.lists[0].cards];
    board.settings.skipDefaultLayoutPrompt = true;
    mock.files.set(workspaceId, JSON.stringify(board));
    const before = mock.files.get(workspaceId);
    await send({ type: 'apply-board-default', targetId: workspaceId });
    const template = mock.configuration['code-kanban.default-template'] as typeof board;
    expect(template.lists.map((list) => [list.title, list.color, list.cards])).toEqual([
      ['Planned', '#123456', []],
      ['Intend', undefined, []],
    ]);
    expect(template.archive).toEqual({ lists: [], cards: [] });
    expect(template.settings).toEqual({ labels: [] });
    expect(mock.files.get(workspaceId)).toBe(before);
    await send({ type: 'apply-board-default', targetId: 'file:///unknown.kanban' });
    expect(mock.configuration['code-kanban.default-template']).toBe(template);
  });
  it('resets a selected board from the board context action even after opting out', async () => {
    const board = buildInitialKanban(['Other']);
    board.settings.skipDefaultLayoutPrompt = true;
    board.lists[0].cards.push({
      id: 'story',
      listId: board.lists[0].id,
      title: 'Story',
      description: '',
      labels: [],
      checkboxes: [],
      comments: [],
    });
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    mock.window.showInformationMessage.mockClear();
    await send({ type: 'reset-board-default', targetId: workspaceId });
    const saved = JSON.parse(mock.files.get(workspaceId)!);
    expect(saved.lists.map((list: { title: string }) => list.title)).toEqual(['To Do']);
    expect(saved.lists[0].cards[0].title).toBe('Story');
    expect(saved.settings.skipDefaultLayoutPrompt).toBe(false);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
    expect(latest().text).toBe(mock.files.get(workspaceId));
  });
  it('opens known boards as text without switching selection and rejects unknown paths', async () => {
    for (const id of [workspaceId, nestedId, masterId]) {
      await send({ type: 'open-board-json', targetId: id });
      expect(mock.commands.executeCommand).toHaveBeenCalledWith('vscode.openWith', mock.Uri.parse(id), 'default');
    }
    await send({ type: 'switch-board-mode', mode: 'master' });
    await send({ type: 'open-board-json', targetId: workspaceId });
    expect(mock.commands.executeCommand).toHaveBeenLastCalledWith(
      'vscode.openWith',
      mock.Uri.parse(workspaceId),
      'default'
    );
    await send({ type: 'switch-board-mode', mode: 'workspace' });
    mock.commands.executeCommand.mockClear();
    await send({ type: 'open-board-json', targetId: 'file:///unknown/private.json' });
    expect(mock.commands.executeCommand).not.toHaveBeenCalled();
    expect(latest().navigation.boardId).toBe(workspaceId);
  });
  it('opens an Explorer board in workspace mode while preserving it and leaving master mode', async () => {
    await send({ type: 'switch-board-mode', mode: 'master' });
    const before = mock.files.get(nestedId);
    await provider.openWorkspaceBoardFile(mock.Uri.parse(nestedId) as never);
    expect(latest().navigation.mode).toBe('workspace');
    expect(latest().navigation.boardId).toBe(nestedId);
    expect(mock.files.get(nestedId)).toBe(before);
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('code-kanban.panel-view.focus');
    expect(mock.configuration['code-kanban.activity-bar-mode']).toBe('panel');
  });

  it('rejects boards outside the workspace without changing selection', async () => {
    await provider.openWorkspaceBoardFile(mock.Uri.parse(masterId) as never);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('inside an open workspace'));
    expect(latest().navigation.boardId).toBe(workspaceId);
  });

  it('publishes valid source boards including their empty columns to the cross-board view', async () => {
    expect(latest().navigation.sourceBoards).toBeUndefined();
    const messages = vi.fn(async () => true);
    let receiveCross!: typeof receive;
    provider.resolveCrossBoardWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: {
        options: {},
        html: '',
        postMessage: messages,
        onDidReceiveMessage: (handler: typeof receive) => {
          receiveCross = handler;
        },
      },
    } as never);
    await receiveCross({ type: 'load' });
    expect(messages.mock.calls.at(-1)![0].navigation.sourceBoards).toHaveLength(3);
  });

  it('loads shared workspace boards, observes their changes, and opens their work items', async () => {
    const remote = 'file:///other/.todo.kanban';
    const index = 'file:///master/.code-kanban-boards/remote.json';
    const board = buildInitialKanban(['To Do']);
    board.lists[0].cards.push({
      id: 'remote-card',
      listId: board.lists[0].id,
      title: 'Remote item',
      description: '',
      labels: [],
      comments: [],
      checkboxes: [],
    });
    mock.files.set(remote, JSON.stringify(board));
    mock.files.set(
      index,
      JSON.stringify({
        root: 'file:///other',
        label: 'Other',
        boards: [{ id: remote, relativePath: '.todo.kanban', exists: true }],
      })
    );
    const directory = 'file:///master/.code-kanban-boards';
    mock.directories.set(directory, [...(mock.directories.get(directory) ?? []), ['remote.json', 1]]);
    await send({ type: 'refresh-boards' });
    expect(latest().navigation.catalog?.some((item) => item.card.id === 'remote-card')).toBe(true);
    const watcherCall = mock.workspace.createFileSystemWatcher.mock.calls.findLast((call) => {
      const pattern = call[0] as unknown as { base?: mock.Uri; pattern?: string };
      return pattern?.base?.toString() === 'file:///other' && pattern.pattern === '.todo.kanban';
    });
    expect(watcherCall).toBeTruthy();
    const watcherIndex = mock.workspace.createFileSystemWatcher.mock.calls.lastIndexOf(watcherCall!);
    const watcher = mock.workspace.createFileSystemWatcher.mock.results[watcherIndex].value;
    board.lists[0].cards[0].title = 'Updated remotely';
    mock.files.set(remote, JSON.stringify(board));
    watcher.onDidChange.mock.calls[0][0](mock.Uri.parse(remote));
    await vi.waitFor(() =>
      expect(latest().navigation.catalog?.some((item) => item.card.title === 'Updated remotely')).toBe(true)
    );
    await send({ type: 'open-source-window', targetId: remote, listId: board.lists[0].id, cardId: 'remote-card', archived: false });
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('vscode.openFolder', mock.Uri.parse('file:///other'), { forceNewWindow: true });
    await send({
      type: 'open-source-work-item',
      targetId: remote,
      listId: board.lists[0].id,
      cardId: 'remote-card',
      archived: false,
    });
    expect(latest().navigation.boardId).toBe(remote);
    expect(mock.window.showErrorMessage).not.toHaveBeenCalled();
  });

  it('persists a source edit to a nonselected board and rejects stale source snapshots', async () => {
    const before = mock.files.get(nestedId)!;
    const changed = JSON.parse(before);
    changed.lists[0].title = 'Changed source';
    await send({ type: 'edit-source-board', boardId: nestedId, baseText: before, kanban: changed });
    expect(JSON.parse(mock.files.get(nestedId)!).lists[0].title).toBe('Changed source');
    expect(mock.files.get(workspaceId)).toBe(text);
    const saved = mock.files.get(nestedId);
    changed.lists[0].title = 'Stale overwrite';
    await send({ type: 'edit-source-board', boardId: nestedId, baseText: before, kanban: changed });
    expect(mock.files.get(nestedId)).toBe(saved);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('source board changed'));
  });

  it('rolls back a source edit if saving fails and rejects out-of-catalog boards', async () => {
    const before = mock.files.get(nestedId)!;
    const changed = JSON.parse(before);
    changed.lists[0].title = 'Not saved';
    mock.save.mockResolvedValueOnce(false);
    await send({ type: 'edit-source-board', boardId: nestedId, baseText: before, kanban: changed });
    expect(mock.files.get(nestedId)).toBe(before);
    await send({ type: 'edit-source-board', boardId: 'file:///outside.kanban', baseText: before, kanban: changed });
    expect(mock.files.get('file:///outside.kanban')).toBeUndefined();
  });

  it('routes Collapse all to only the requested section', async () => {
    const crossMessages = vi.fn(async () => true);
    provider.resolveCrossBoardWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: { options: {}, html: '', postMessage: crossMessages, onDidReceiveMessage: vi.fn() },
    } as never);
    postMessage.mockClear();
    await provider.collapseAllColumns('cross-board');
    expect(crossMessages).toHaveBeenCalledWith({ type: 'collapse-all-columns' });
    expect(postMessage).not.toHaveBeenCalled();
    crossMessages.mockClear();
    await provider.collapseAllColumns('board');
    expect(postMessage).toHaveBeenCalledWith({ type: 'collapse-all-columns' });
    expect(crossMessages).not.toHaveBeenCalled();
  });

  it('does not log changes merely observed while refreshing workspace or master boards', async () => {
    await populateTasks();
    const before = mock.files.get(nestedId)!;
    const changed = JSON.parse(before);
    changed.lists[0].cards[0].title = 'Logged story';
    await send({ type: 'edit-source-board', boardId: nestedId, baseText: before, kanban: changed });
    const master = buildInitialKanban(['To Do']);
    master.lists[0].cards.push({
      id: 'external',
      listId: master.lists[0].id,
      title: 'External master story',
      description: '',
      labels: [],
      comments: [],
      checkboxes: [],
    });
    mock.files.set(masterId, JSON.stringify(master));
    await send({ type: 'refresh-boards' });
    await masterActionLog.write(undefined, []);
    const records = vi.mocked(appendFile).mock.calls.flatMap((call) =>
      String(call[1])
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    );
    expect(records.some((record) => record.event === 'board-change')).toBe(false);
    expect(
      vi.mocked(appendFile).mock.calls.every((call) => String(call[0]).endsWith('/master/master.kanban.log'))
    ).toBe(true);
  });
  it('defers saved history reads until audit opens and defaults to the active board without scanning directories', async () => {
    expect(stateReads).not.toContain('code-kanban.audit-history');
    expect(stateReads.some((key) => key.includes('.entry.'))).toBe(false);
    state.set('code-kanban.audit-history', {
      boards: [],
      entries: [
        {
          id: 'root-action',
          at: '2026-11-13T12:00:00Z',
          boardId: workspaceId,
          boardLabel: 'Root',
          column: 'To Do',
          action: 'Changed',
        },
        {
          id: 'nested-action',
          at: '2026-11-13T12:00:00Z',
          boardId: nestedId,
          boardLabel: 'Nested',
          column: 'To Do',
          action: 'Changed',
        },
      ],
    });
    const messages = vi.fn(async () => true);
    let receiveAudit!: typeof receive;
    provider.resolveAuditWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: {
        options: {},
        html: '',
        postMessage: messages,
        onDidReceiveMessage: (handler: typeof receive) => {
          receiveAudit = handler;
        },
      },
    } as never);
    mock.workspace.fs.readDirectory.mockClear();
    await receiveAudit({ type: 'load' });
    expect(mock.workspace.fs.readDirectory).not.toHaveBeenCalled();
    expect(messages.mock.calls.at(-1)![0].navigation.auditAllBoards).toBe(false);
    expect(messages.mock.calls.at(-1)![0].navigation.auditEntries.map((entry: { id: string }) => entry.id)).toEqual([
      'root-action',
    ]);
    await receiveAudit({ type: 'set-audit-scope', allBoards: true });
    expect(mock.workspace.fs.readDirectory).toHaveBeenCalled();
    expect(messages.mock.calls.at(-1)![0].navigation.auditEntries.map((entry: { id: string }) => entry.id)).toEqual([
      'root-action',
      'nested-action',
    ]);
    mock.workspace.fs.readDirectory.mockClear();
    await receiveAudit({ type: 'set-audit-scope', allBoards: false });
    await send({ type: 'select-board', targetId: nestedId });
    expect(messages.mock.calls.at(-1)![0].navigation.auditEntries.map((entry: { id: string }) => entry.id)).toEqual([
      'nested-action',
    ]);
    await receiveAudit({ type: 'refresh-audit' });
    expect(mock.workspace.fs.readDirectory).not.toHaveBeenCalled();
  });
  it('records workspace edits in Audit History and reveals the owning card with expansion', async () => {
    await populateTasks();
    const before = mock.files.get(nestedId)!;
    const changed = JSON.parse(before);
    changed.lists[0].cards[0].title = 'Audited title';
    await send({ type: 'edit-source-board', boardId: nestedId, baseText: before, kanban: changed });
    const auditMessages = vi.fn(async () => true);
    let receiveAudit!: typeof receive;
    provider.resolveAuditWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: {
        options: {},
        html: '',
        postMessage: auditMessages,
        onDidReceiveMessage: (handler: typeof receive) => {
          receiveAudit = handler;
        },
      },
    } as never);
    await receiveAudit({ type: 'load' });
    await receiveAudit({ type: 'set-audit-scope', allBoards: true });
    expect(latest().navigation.auditEntries).toBeUndefined();
    const event = auditMessages.mock.calls
      .at(-1)![0]
      .navigation.auditEntries.find((entry: { card?: { title: string } }) => entry.card?.title === 'Audited title');
    expect(event.action).toContain('Title changed');
    await send({ type: 'reveal-audit-item', entryId: event.id });
    expect(latest().navigation.boardId).toBe(nestedId);
    expect(postMessage.mock.calls.at(-1)![0].flashCard).toMatchObject({ cardId: 'card', reveal: true });
  });

  const populateTasks = async () => {
    for (const id of [workspaceId, nestedId]) {
      const board = buildInitialKanban(['To Do']);
      board.lists[0].id = 'list';
      board.lists[0].cards = [
        {
          id: 'card',
          listId: 'list',
          title: id === nestedId ? 'Nested work' : 'Root work',
          description: 'search description',
          dueDate: undefined,
          labels: [],
          comments: [{ id: 'comment', comment: 'needle' }],
          checkboxes: [{ id: 'task', title: 'Checklist task', checked: false }],
        },
      ];
      mock.files.set(id, JSON.stringify({ ...board, extra: 'preserve me' }));
    }
    await send({ type: 'refresh-boards' });
  };

  const connectTaskless = async () => {
    let receiveTaskless!: typeof receive;
    const messages = vi.fn(async () => true);
    provider.resolveTasklessWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: {
        options: {},
        html: '',
        postMessage: messages,
        onDidReceiveMessage: (handler: typeof receive) => {
          receiveTaskless = handler;
        },
      },
    } as never);
    await receiveTaskless({ type: 'load' });
    return { messages, receiveTaskless };
  };

  it.each([true, false])('deletes a catalog task and restores it when saving fails (save: %s)', async (success) => {
    await populateTasks();
    const before = mock.files.get(nestedId);
    mock.save.mockResolvedValueOnce(success);
    await send({ type: 'delete-catalog-task', targetId: nestedId, listId: 'list', cardId: 'card', taskId: 'task' });
    if (success) {
      const saved = JSON.parse(mock.files.get(nestedId)!);
      expect(saved.lists[0].cards).toHaveLength(1);
      expect(saved.lists[0].cards[0].checkboxes).toEqual([]);
      expect(saved.extra).toBe('preserve me');
    } else expect(mock.files.get(nestedId)).toBe(before);
  });

  it('creates a recurring successor on the source board when completing a cross-board card', async () => {
    await populateTasks();
    const nested = JSON.parse(mock.files.get(nestedId)!);
    nested.lists.push({ id: 'done', title: 'Done', cards: [] });
    nested.lists[0].cards[0].recurring = true;
    mock.files.set(nestedId, JSON.stringify(nested));
    await send({ type: 'refresh-boards' });
    const rootBefore = mock.files.get(workspaceId);
    await send({
      type: 'move-source-column',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      archived: false,
      column: 'done',
      index: 0,
    });
    const saved = JSON.parse(mock.files.get(nestedId)!);
    expect(saved.lists[1].cards[0]).toMatchObject({ id: 'card', iteration: 0 });
    expect(saved.lists[0].cards[0]).toMatchObject({
      title: nested.lists[0].cards[0].title,
      recurring: true,
      iteration: 1,
    });
    expect(saved.lists[1].cards[0].recurrenceNextId).toBe(saved.lists[0].cards[0].id);
    expect(mock.files.get(workspaceId)).toBe(rootBefore);
  });

  it('moves a unified card to the matching column on its original board only', async () => {
    await populateTasks();
    const nested = JSON.parse(mock.files.get(nestedId)!);
    nested.lists.push({ id: 'done', title: 'Done', cards: [] });
    mock.files.set(nestedId, JSON.stringify(nested));
    await send({ type: 'refresh-boards' });
    const rootBefore = mock.files.get(workspaceId);
    await send({
      type: 'move-source-column',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      archived: false,
      column: 'done',
      index: 0,
    });
    const saved = JSON.parse(mock.files.get(nestedId)!);
    expect(saved.lists[0].cards).toEqual([]);
    expect(saved.lists[1].cards[0]).toMatchObject({ id: 'card', listId: 'done' });
    expect(saved.lists[1].cards[0].columnHistory[0]).toMatchObject({
      fromColumnId: 'list',
      toColumnId: 'done',
      toColumnTitle: 'Done',
    });
    expect(mock.files.get(workspaceId)).toBe(rootBefore);
  });

  it('converts a task on a nonselected board and preserves unrelated fields', async () => {
    await populateTasks();
    const originalRoot = mock.files.get(workspaceId);
    await send({ type: 'convert-catalog-task', targetId: nestedId, listId: 'list', cardId: 'card', taskId: 'task' });
    const saved = JSON.parse(mock.files.get(nestedId)!);
    expect(saved.lists[0].cards[0].checkboxes).toEqual([]);
    expect(saved.lists[0].cards[1]).toMatchObject({
      title: 'Checklist task',
      listId: 'list',
      checkboxes: [],
      parentId: 'card',
    });
    expect(saved.extra).toBe('preserve me');
    expect(mock.files.get(workspaceId)).toBe(originalRoot);
    expect(latest().navigation.boardId).toBe(workspaceId);
  });

  it('rolls back both conversion changes when saving fails', async () => {
    await populateTasks();
    const before = mock.files.get(nestedId);
    mock.save.mockResolvedValueOnce(false);
    await send({ type: 'convert-catalog-task', targetId: nestedId, listId: 'list', cardId: 'card', taskId: 'task' });
    expect(mock.files.get(nestedId)).toBe(before);
  });

  it('appends a batch to a nonselected board while preserving completed tasks and external fields', async () => {
    await populateTasks();
    const { messages, receiveTaskless } = await connectTaskless();
    const originalRoot = mock.files.get(workspaceId);
    const nested = JSON.parse(mock.files.get(nestedId)!);
    nested.lists[0].cards[0].checkboxes[0].checked = true;
    nested.lists[0].cards[0].description = 'External edit';
    mock.files.set(nestedId, JSON.stringify(nested));
    await receiveTaskless({
      type: 'add-catalog-tasks',
      requestId: 'batch',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      titles: [' First new task ', 'Second new task'],
    });
    const saved = JSON.parse(mock.files.get(nestedId)!);
    const tasks = saved.lists[0].cards[0].checkboxes;
    expect(tasks.map((task: { title: string }) => task.title)).toEqual([
      'Checklist task',
      'First new task',
      'Second new task',
    ]);
    expect(tasks.map((task: { checked: boolean }) => task.checked)).toEqual([true, false, false]);
    expect(new Set(tasks.map((task: { id: string }) => task.id)).size).toBe(3);
    expect(saved.lists[0].cards[0].description).toBe('External edit');
    expect(saved.extra).toBe('preserve me');
    expect(mock.files.get(workspaceId)).toBe(originalRoot);
    expect(latest().navigation.boardId).toBe(workspaceId);
    expect(messages.mock.calls.at(-1)![0]).toMatchObject({
      type: 'task-batch-result',
      requestId: 'batch',
      success: true,
    });
    expect(latest().navigation.catalog?.find((item) => item.boardId === nestedId)?.card.checkboxes).toHaveLength(3);
  });

  it('adds tasks to a story moved to another column while its draft was open', async () => {
    await populateTasks();
    const { receiveTaskless } = await connectTaskless();
    const nested = JSON.parse(mock.files.get(nestedId)!);
    nested.lists.push({ id: 'moved', title: 'Moved', cards: nested.lists[0].cards });
    nested.lists[0].cards = [];
    mock.files.set(nestedId, JSON.stringify(nested));
    await receiveTaskless({
      type: 'add-catalog-tasks',
      requestId: 'batch',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      titles: ['New task'],
    });
    expect(JSON.parse(mock.files.get(nestedId)!).lists[1].cards[0].checkboxes).toHaveLength(2);
  });

  it('keeps a failed batch retryable and rejects removed, archived and forged targets', async () => {
    await populateTasks();
    const { messages, receiveTaskless } = await connectTaskless();
    const original = mock.files.get(nestedId);
    const message = {
      type: 'add-catalog-tasks',
      requestId: 'batch',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      titles: ['New task'],
    };
    mock.save.mockResolvedValueOnce(false);
    await receiveTaskless(message);
    expect(mock.files.get(nestedId)).toBe(original);
    expect(messages.mock.calls.at(-1)![0]).toMatchObject({ success: false });
    await receiveTaskless(message);
    expect(JSON.parse(mock.files.get(nestedId)!).lists[0].cards[0].checkboxes).toHaveLength(2);
    const saved = mock.files.get(nestedId);
    await receiveTaskless({ ...message, titles: [' '] });
    expect(mock.files.get(nestedId)).toBe(saved);
    await receiveTaskless({ ...message, targetId: 'file:///outside/private.kanban' });
    expect(messages.mock.calls.at(-1)![0]).toMatchObject({ success: false });
    const nested = JSON.parse(saved!);
    nested.archive.cards = nested.lists[0].cards;
    nested.lists[0].cards = [];
    mock.files.set(nestedId, JSON.stringify(nested));
    await receiveTaskless(message);
    expect(JSON.parse(mock.files.get(nestedId)!).archive.cards[0].checkboxes).toHaveLength(2);
    expect(messages.mock.calls.at(-1)![0]).toMatchObject({ success: false });
  });

  it('loads the catalog when only the Taskless native view is resolved', async () => {
    const localSubscriptions: Array<{ dispose: () => void }> = [];
    const state = new Map<string, unknown>();
    const local = new PanelBoardViewProvider(
      {
        extensionUri: mock.Uri.parse('file:///extension'),
        subscriptions: localSubscriptions,
        workspaceState: {
          get: (key: string) => state.get(key),
          update: async (key: string, value: unknown) => {
            state.set(key, value);
          },
        },
      } as never,
      mock.workspace.createFileSystemWatcher() as never
    );
    let receiveOnly!: typeof receive;
    const messages = vi.fn(async () => true);
    try {
      local.resolveTasklessWebviewView({
        visible: true,
        onDidDispose: vi.fn(),
        webview: {
          options: {},
          html: '',
          postMessage: messages,
          onDidReceiveMessage: (handler: typeof receive) => {
            receiveOnly = handler;
          },
        },
      } as never);
      await receiveOnly({ type: 'load' });
      expect(messages.mock.calls.at(-1)![0].navigation.catalogBoardCount).toBe(3);
      expect(local.isVisible).toBe(true);
    } finally {
      for (const subscription of localSubscriptions) subscription.dispose();
    }
  });

  it.each([workspaceId, nestedId, masterId])(
    'updates button counts after moving a story on %s without file watcher events',
    async (id) => {
      await populateTasks();
      const initial = JSON.parse(mock.files.get(workspaceId)!);
      initial.lists[0].color = '#123456';
      initial.lists.push({ ...buildInitialKanban(['Active']).lists[0], id: 'active', color: '#abcdef' });
      mock.files.set(id, JSON.stringify(initial));
      await send({ type: 'refresh-boards' });
      if (id === masterId) await send({ type: 'switch-board-mode', mode: 'master' });
      else if (id === nestedId) await send({ type: 'select-board', targetId: nestedId });
      expect(latest().navigation.columnCounts?.[id]).toEqual([1, 0]);
      expect(latest().navigation.columnColors?.[id]).toEqual(['#123456', '#abcdef']);
      const moved = { ...initial, lists: moveCardAcrossList(initial.lists, 'list', 0, 'active', 0) };
      await send({ type: 'edit', boardId: id, kanban: moved });
      expect(latest().navigation.boardId).toBe(id);
      expect(latest().navigation.columnCounts?.[id]).toEqual([0, 1]);
      expect(latest().navigation.catalog?.find((item) => item.boardId === id && item.card.id === 'card')?.listId).toBe(
        'active'
      );
    }
  );

  it.each([workspaceId, nestedId, masterId])('adds selections to the selected board %s', async (id) => {
    if (id === masterId) await send({ type: 'switch-board-mode', mode: 'master' });
    else await send({ type: 'select-board', targetId: id });
    const add = await provider.captureSelectionTarget();
    await add(['One', 'Two']);
    expect(JSON.parse(mock.files.get(id)!).lists[0].cards.map((card: { title: string }) => card.title)).toEqual([
      'One',
      'Two',
    ]);
    for (const other of [workspaceId, nestedId, masterId].filter((other) => other !== id))
      expect(mock.files.get(other)).toBe(text);
  });

  it('clears preference only in the selected column and cancellation preserves values', async () => {
    await populateTasks();
    const board = JSON.parse(mock.files.get(workspaceId)!);
    board.lists[0].cards[0].userPreference = 5;
    board.lists[0].cards.push({ ...board.lists[0].cards[0], id: 'second', title: 'Second', userPreference: 0 });
    board.lists.push({
      id: 'other',
      title: 'Other',
      cards: [{ ...board.lists[0].cards[0], id: 'third', listId: 'other', userPreference: 9 }],
    });
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    const before = mock.files.get(workspaceId);
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(mock.files.get(workspaceId)).toBe(before);
    await send({ type: 'clear-user-preference', listId: board.lists[0].id });
    const updated = JSON.parse(mock.files.get(workspaceId)!);
    expect(updated.lists[0].cards.map((card: { userPreference: number }) => card.userPreference)).toEqual([0, 0]);
    expect(updated.lists[1].cards[0].userPreference).toBe(9);
  });

  it('resumes dismissed preference comparisons and discards them on explicit cancel', async () => {
    await populateTasks();
    const board = JSON.parse(mock.files.get(workspaceId)!);
    board.lists[0].cards.push(...['second', 'third', 'fourth'].map((id) => ({
      ...board.lists[0].cards[0], id, title: id,
    })));
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    const pick = mock.window.showQuickPick;
    pick.mockImplementationOnce(async (choices: any) => choices[0]);
    pick.mockResolvedValueOnce(undefined);
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(pick).toHaveBeenCalledTimes(2);
    const interruptedPair = pick.mock.calls[1][0];
    pick.mockImplementationOnce(async (choices: any) => choices.find((choice: any) => choice.label === 'Cancel'));
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(pick).toHaveBeenCalledTimes(3);
    expect(pick.mock.calls[2][0]).toEqual(interruptedPair);
    pick.mockResolvedValueOnce(undefined);
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(pick.mock.calls[3][0]).toEqual(pick.mock.calls[0][0]);
  });

  it('resumes earlier comparisons after work items are added, including across multiple pauses', async () => {
    await populateTasks();
    const board = JSON.parse(mock.files.get(workspaceId)!);
    board.lists[0].cards.push(...['second', 'third', 'fourth'].map((id) => ({
      ...board.lists[0].cards[0], id, title: id, userPreference: 0,
    })));
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    const pick = mock.window.showQuickPick;
    pick.mockImplementationOnce(async (choices: any) => choices[0]).mockResolvedValueOnce(undefined);
    await send({ type: 'user-preference', listId: board.lists[0].id });
    const interruptedPair = pick.mock.calls[1][0];
    board.lists[0].cards.unshift({ ...board.lists[0].cards[0], id: 'new', title: 'New', userPreference: 0 });
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    pick.mockImplementationOnce(async (choices: any) => choices[0]).mockResolvedValueOnce(undefined);
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(pick.mock.calls[2][0]).toEqual(interruptedPair);
    const nextPair = pick.mock.calls[3][0];
    board.lists[0].cards.push({ ...board.lists[0].cards[0], id: 'newer', title: 'Newer', userPreference: 0 });
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    pick.mockImplementation(async (choices: any) => choices[0]);
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(pick.mock.calls[4][0]).toEqual(nextPair);
    const result = JSON.parse(mock.files.get(workspaceId)!);
    expect(result.lists[0].cards.map((card: { userPreference: number }) => card.userPreference).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(pick.mock.calls.slice(4).some(([choices]: any) => choices.some((choice: any) => choice.label === 'New'))).toBe(true);
    expect(pick.mock.calls.slice(4).some(([choices]: any) => choices.some((choice: any) => choice.label === 'Newer'))).toBe(true);
  });

  it('migrates an unfinished preference session saved by the previous version', async () => {
    await populateTasks();
    const board = JSON.parse(mock.files.get(workspaceId)!);
    board.lists[0].cards.push(...['second', 'third', 'fourth'].map((id) => ({
      ...board.lists[0].cards[0], id, title: id, userPreference: 0,
    })));
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    const pick = mock.window.showQuickPick;
    pick.mockImplementationOnce(async (choices: any) => choices[0]).mockResolvedValueOnce(undefined);
    const message = { type: 'user-preference', listId: board.lists[0].id };
    await send(message);
    const interruptedPair = pick.mock.calls[1][0];
    const sessions = state.get('code-kanban.preference-progress') as Record<string, any>;
    const old = Object.values(sessions)[0];
    old.answers = old.decisions.map((decision: any) => decision.winner === decision.a ? 'a' : 'b');
    delete old.decisions;
    delete old.tokens;
    state.set('code-kanban.preference-progress', sessions);
    pick.mockResolvedValueOnce(undefined);
    await send(message);
    expect(pick.mock.calls[2][0]).toEqual(interruptedPair);
    expect(Object.values(state.get('code-kanban.preference-progress') as Record<string, any>)[0].decisions).toHaveLength(1);
  });

  it('undoes preference selections back to the beginning and can undo the final selection', async () => {
    await populateTasks();
    const board = JSON.parse(mock.files.get(workspaceId)!);
    board.lists[0].cards.push(...['second', 'third'].map((id) => ({
      ...board.lists[0].cards[0], id, title: id, userPreference: 0,
    })));
    mock.files.set(workspaceId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    const pick = mock.window.showQuickPick;
    pick.mockImplementationOnce(async (choices: any) => choices[0]);
    pick.mockImplementationOnce(async (choices: any) => choices.find((choice: any) => choice.label === 'Undo'));
    pick.mockResolvedValueOnce(undefined);
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(pick.mock.calls[2][0]).toEqual(pick.mock.calls[0][0]);
    const saved = state.get('code-kanban.preference-progress') as Record<string, { decisions: unknown[] }>;
    expect(Object.values(saved)[0].decisions).toEqual([]);
    let finalUndo = false;
    let lastPair: unknown;
    pick.mockImplementation(async (choices: any) => {
      if (finalUndo) return undefined;
      if (choices.some((choice: any) => choice.label === 'Save ranking')) {
        finalUndo = true;
        return choices.find((choice: any) => choice.label === 'Undo');
      }
      lastPair = choices;
      return choices[0];
    });
    await send({ type: 'user-preference', listId: board.lists[0].id });
    expect(finalUndo).toBe(true);
    expect(pick.mock.calls.at(-1)![0]).toEqual(lastPair);
  });

  it('retains cross-board choices when a story moves and another is removed', async () => {
    await populateTasks();
    const left = JSON.parse(mock.files.get(workspaceId)!);
    const right = JSON.parse(mock.files.get(nestedId)!);
    const column = left.lists[0];
    right.lists[0].cards = [];
    column.cards = ['a', 'b', 'c', 'd'].map((id) => ({ ...column.cards[0], id, title: id, userPreference: 0 }));
    mock.files.set(workspaceId, JSON.stringify(left));
    mock.files.set(nestedId, JSON.stringify(right));
    await send({ type: 'refresh-boards' });
    const scopes = [
      { boardId: workspaceId, listIds: [column.id] },
      { boardId: nestedId, listIds: [right.lists[0].id] },
    ];
    const message = { type: 'user-preference', scopes, preferenceColumn: 'to do' };
    const pick = mock.window.showQuickPick;
    pick.mockImplementationOnce(async (choices: any) => choices[0]).mockResolvedValueOnce(undefined);
    await send(message);
    const prior = state.get('code-kanban.preference-progress') as Record<string, { decisions: unknown[] }>;
    expect(Object.values(prior)[0].decisions).toHaveLength(1);
    const moved = column.cards.shift();
    right.lists[0].cards.push({ ...moved, listId: right.lists[0].id });
    column.cards = column.cards.filter((card: { id: string }) => card.id !== 'd');
    column.cards.push({ ...moved, id: 'new', title: 'new', userPreference: 0 });
    mock.files.set(workspaceId, JSON.stringify(left));
    mock.files.set(nestedId, JSON.stringify(right));
    await send({ type: 'refresh-boards' });
    pick.mockResolvedValueOnce(undefined);
    await send(message);
    const resumed = state.get('code-kanban.preference-progress') as Record<string, { decisions: unknown[]; signature: string }>;
    expect(Object.values(resumed)[0].decisions).toHaveLength(1);
    expect(JSON.parse(Object.values(resumed)[0].signature).find((item: { cardId: string }) => item.cardId === 'a').boardId).toBe(nestedId);
    pick.mockImplementation(async (choices: any) => choices[0]);
    await send(message);
    const completed = [workspaceId, nestedId].flatMap((id) => JSON.parse(mock.files.get(id)!).lists[0].cards);
    expect(completed.map((card: { userPreference: number }) => card.userPreference).sort()).toEqual([1, 2, 3, 4]);
    expect(completed.find((card: { id: string }) => card.id === 'a').userPreference)
      .toBeLessThan(completed.find((card: { id: string }) => card.id === 'b').userPreference);
  });

  it('adds a bookmark to the selected work item and cancellation leaves the board unchanged', async () => {
    await populateTasks();
    const uri = mock.Uri.parse('file:///workspace/src/example.ts');
    const before = mock.files.get(workspaceId);
    promptBookmark.mockResolvedValueOnce(undefined);
    await provider.addWorkItemBookmark(uri as never, new mock.Position(4, 7) as never);
    expect(mock.files.get(workspaceId)).toBe(before);
    promptBookmark.mockResolvedValueOnce({ cardId: 'card', title: 'Example' });
    await provider.addWorkItemBookmark(uri as never, new mock.Position(4, 7) as never);
    expect(JSON.parse(mock.files.get(workspaceId)!).lists[0].cards[0].bookmarks).toEqual([
      expect.objectContaining({ uri: uri.toString(), line: 4, character: 7, title: 'Example', id: expect.any(String) }),
    ]);
  });

  it('adds all TODO bookmarks to the selected work item and leaves the board unchanged on cancel', async () => {
    await populateTasks();
    const uri = mock.Uri.parse('file:///workspace/src/example.ts');
    const todos = [{ line: 2, character: 3, title: 'First' }, { line: 7, character: 1, title: 'Second' }];
    const before = mock.files.get(workspaceId);
    mock.window.showQuickPick.mockResolvedValueOnce(undefined);
    await provider.addTodoBookmarks(uri as never, todos);
    expect(mock.files.get(workspaceId)).toBe(before);
    mock.window.showQuickPick.mockResolvedValueOnce({ label: 'Story', cardId: 'card' } as never);
    await provider.addTodoBookmarks(uri as never, todos);
    expect(JSON.parse(mock.files.get(workspaceId)!).lists[0].cards[0].bookmarks).toEqual(
      todos.map((todo) => expect.objectContaining({ ...todo, uri: uri.toString(), id: expect.any(String) }))
    );
  });

  it('adds parented selections to the captured board after switching views', async () => {
    await send({ type: 'select-board', targetId: nestedId });
    const add = await provider.captureSelectionTarget(true);
    await send({ type: 'switch-board-mode', mode: 'master' });
    await add(['One', 'Two'], 'Parent');
    const [parent, ...children] = JSON.parse(mock.files.get(nestedId)!).lists[0].cards;
    expect(parent.title).toBe('Parent');
    expect(children.map((card: { title: string }) => card.title)).toEqual(['One', 'Two']);
    expect(children.every((card: { parentId: string }) => card.parentId === parent.id)).toBe(true);
    expect(mock.files.get(masterId)).toBe(text);
  });
  it('rolls back the parent and children if saving the selection fails', async () => {
    const add = await provider.captureSelectionTarget(true);
    const before = mock.files.get(workspaceId);
    mock.save.mockResolvedValueOnce(false);
    await add(['One', 'Two'], 'Parent');
    expect(mock.files.get(workspaceId)).toBe(before);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('could not be saved'));
  });

  it('keeps the captured board if navigation changes during the title prompt', async () => {
    mock.files.set(nestedId, JSON.stringify({ ...JSON.parse(text), extra: 'preserved' }));
    await send({ type: 'select-board', targetId: nestedId });
    const add = await provider.captureSelectionTarget();
    await send({ type: 'switch-board-mode', mode: 'master' });
    await add(['One', 'Two'], 'Title');
    const board = JSON.parse(mock.files.get(nestedId)!);
    expect(board.extra).toBe('preserved');
    expect(board.lists[0].cards[0].checkboxes).toHaveLength(2);
    expect(mock.files.get(masterId)).toBe(text);
  });

  it('indexes all cached workspace boards including comments and tasks', async () => {
    await populateTasks();
    expect(latest().navigation.catalogBoardCount).toBe(3);
    expect(
      latest()
        .navigation.catalog?.map((item) => item.card.title)
        .sort()
    ).toEqual(['Nested work', 'Root work']);
    expect(latest().navigation.catalog?.[0].card.comments[0].comment).toBe('needle');
    await send({ type: 'switch-board-mode', mode: 'master' });
    expect(latest().navigation.catalogBoardCount).toBe(3);
    expect(latest().navigation.catalog).toHaveLength(2);
  });

  it('batches rapid checkbox changes into one board save and flushes before another action', async () => {
    await populateTasks();
    const board = JSON.parse(mock.files.get(nestedId)!);
    board.lists[0].cards[0].checkboxes.push({ id: 'another', title: 'Another', checked: false });
    mock.files.set(nestedId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    mock.workspace.applyEdit.mockClear();
    vi.useFakeTimers();
    await send({ type: 'queue-task-update', requestId: 'one', boardId: nestedId, listId: 'list', cardId: 'card', taskId: 'task', fields: { checked: true } });
    await vi.advanceTimersByTimeAsync(3000);
    await send({ type: 'queue-task-update', requestId: 'two', boardId: nestedId, listId: 'list', cardId: 'card', taskId: 'another', fields: { checked: true } });
    expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3999);
    expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const saved = JSON.parse(mock.files.get(nestedId)!);
    expect(saved.lists[0].cards[0].checkboxes.map((task: { checked: boolean }) => task.checked)).toEqual([true, true]);
    expect(mock.workspace.applyEdit).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'task-updates-result', requestIds: ['one', 'two'], success: true }));
    await send({ type: 'queue-task-update', requestId: 'three', boardId: nestedId, listId: 'list', cardId: 'card', taskId: 'task', fields: { checked: false } });
    await send({ type: 'refresh-boards' });
    expect(JSON.parse(mock.files.get(nestedId)!).lists[0].cards[0].checkboxes[0].checked).toBe(false);
  });

  it('keeps a queued task change when a source-board edit immediately follows it', async () => {
    await populateTasks();
    const baseText = mock.files.get(nestedId)!;
    const proposed = JSON.parse(baseText);
    proposed.lists[0].cards[0].checkboxes[0].checked = true;
    proposed.lists[0].cards[0].description = 'Edited while task was pending';
    await send({ type: 'queue-task-update', requestId: 'task', boardId: nestedId, listId: 'list', cardId: 'card', taskId: 'task', fields: { checked: true } });
    await send({ type: 'edit-source-board', boardId: nestedId, baseText, kanban: proposed });
    const saved = JSON.parse(mock.files.get(nestedId)!);
    expect(saved.lists[0].cards[0]).toMatchObject({ description: 'Edited while task was pending', checkboxes: [{ id: 'task', checked: true }] });
  });

  it('updates only the requested source task and preserves latest external fields', async () => {
    await populateTasks();
    const originalRoot = mock.files.get(workspaceId);
    const nested = JSON.parse(mock.files.get(nestedId)!);
    nested.lists[0].cards[0].description = 'External edit';
    mock.files.set(nestedId, JSON.stringify(nested));
    await send({
      type: 'toggle-catalog-task',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      taskId: 'task',
      completed: true,
    });
    const saved = JSON.parse(mock.files.get(nestedId)!);
    expect(saved.lists[0].cards[0].checkboxes[0].checked).toBe(true);
    expect(saved.lists[0].cards[0].description).toBe('External edit');
    expect(saved.extra).toBe('preserve me');
    expect(mock.files.get(workspaceId)).toBe(originalRoot);
    expect(latest().navigation.boardId).toBe(workspaceId);
    expect(latest().navigation.catalog?.find((item) => item.boardId === nestedId)?.card.checkboxes[0].checked).toBe(
      true
    );
  });

  it('selects a task parent board without requesting the editor', async () => {
    await populateTasks();
    await send({ type: 'set-section-state', sections: { board: true, tasks: false } });
    await send({ type: 'open-work-item', targetId: nestedId, listId: 'list', cardId: 'card', navigateOnly: true });
    expect(latest().navigation.boardId).toBe(nestedId);
    expect(latest().navigation.sections).toEqual({ board: true, tasks: false });
    expect(postMessage.mock.calls.at(-1)![0].openCard).toBeUndefined();
    expect(postMessage.mock.calls.at(-1)![0].flashCard).toEqual({ listId: 'list', cardId: 'card', archived: false });
    await send({ type: 'open-work-item', targetId: nestedId, listId: 'list', cardId: 'card', navigateOnly: true });
    expect(postMessage.mock.calls.at(-1)![0].flashCard).toEqual({ listId: 'list', cardId: 'card', archived: false });
  });

  it('navigates to the owning card without changing section state', async () => {
    await populateTasks();
    await send({ type: 'set-section-state', sections: { board: true, tasks: false } });
    await send({ type: 'open-work-item', targetId: nestedId, listId: 'list', cardId: 'card' });
    expect(latest().navigation.boardId).toBe(nestedId);
    expect(latest().navigation.sections).toEqual({ board: true, tasks: false });
    expect(postMessage.mock.calls.at(-1)![0].openCard).toEqual({ listId: 'list', cardId: 'card', archived: false });
  });

  it('rejects task targets outside the catalog and tolerates unreadable cached boards', async () => {
    await populateTasks();
    const original = mock.files.get(nestedId);
    await send({
      type: 'toggle-catalog-task',
      targetId: masterId,
      listId: 'list',
      cardId: 'card',
      taskId: 'task',
      completed: true,
    });
    expect(mock.files.get(nestedId)).toBe(original);
    expect(mock.window.showErrorMessage).toHaveBeenCalled();
    mock.files.set(nestedId, 'invalid json');
    await send({ type: 'refresh-boards' });
    expect(latest().navigation.catalogErrors).toHaveLength(1);
    expect(latest().navigation.error).toBeUndefined();
  });

  it('includes archived tasks but rejects changing them', async () => {
    await populateTasks();
    const board = JSON.parse(mock.files.get(nestedId)!);
    board.archive.cards = board.lists[0].cards;
    board.lists[0].cards = [];
    mock.files.set(nestedId, JSON.stringify(board));
    await send({ type: 'refresh-boards' });
    expect(latest().navigation.catalog?.find((item) => item.boardId === nestedId)?.archived).toBe(true);
    const original = mock.files.get(nestedId);
    await send({
      type: 'toggle-catalog-task',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      archived: true,
      taskId: 'task',
      completed: true,
    });
    expect(mock.files.get(nestedId)).toBe(original);
    expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('read-only'));
  });

  it('shows workspace and master tasks in both modes and navigates across modes', async () => {
    await populateTasks();
    mock.files.set(masterId, mock.files.get(nestedId)!);
    await send({ type: 'refresh-boards' });
    expect(latest().navigation.catalog).toHaveLength(3);
    await send({ type: 'open-work-item', targetId: masterId, listId: 'list', cardId: 'card', navigateOnly: true });
    expect(latest().navigation.mode).toBe('master');
    expect(latest().navigation.boardId).toBe(masterId);
    expect(latest().navigation.catalog).toHaveLength(3);
    await send({
      type: 'toggle-catalog-task',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      taskId: 'task',
      completed: true,
    });
    expect(latest().navigation.mode).toBe('master');
    expect(JSON.parse(mock.files.get(nestedId)!).lists[0].cards[0].checkboxes[0].checked).toBe(true);
    await send({ type: 'open-work-item', targetId: nestedId, listId: 'list', cardId: 'card', navigateOnly: true });
    expect(latest().navigation.mode).toBe('workspace');
    expect(latest().navigation.boardId).toBe(nestedId);
    expect(postMessage.mock.calls.at(-1)![0].openCard).toBeUndefined();
  });

  it('deduplicates a master in the workspace and gives workspace navigation precedence', async () => {
    await populateTasks();
    mock.configuration['code-kanban.master-board'] = nestedId;
    await send({ type: 'switch-board-mode', mode: 'master' });
    expect(latest().navigation.mode).toBe('master');
    expect(latest().navigation.catalogBoardCount).toBe(2);
    expect(latest().navigation.catalog?.filter((item) => item.boardId === nestedId)).toHaveLength(1);
    await send({ type: 'open-work-item', targetId: nestedId, listId: 'list', cardId: 'card', navigateOnly: true });
    expect(latest().navigation.mode).toBe('workspace');
    expect(latest().navigation.boardId).toBe(nestedId);
  });

  it('indexes other workspace folders and selects the owning workspace root', async () => {
    await populateTasks();
    const other = 'file:///other/nested.kanban';
    mock.workspace.workspaceFolders.push({ uri: mock.Uri.parse('file:///other'), name: 'Other' });
    mock.directories.set('file:///other', [['nested.kanban', 1]]);
    mock.files.set(other, mock.files.get(nestedId)!);
    await send({ type: 'refresh-boards' });
    expect(latest().navigation.catalog?.some((item) => item.boardId === other)).toBe(true);
    await send({ type: 'open-work-item', targetId: other, listId: 'list', cardId: 'card', navigateOnly: true });
    expect(latest().navigation.workspaceRootId).toBe('file:///other');
    expect(latest().navigation.boardId).toBe(other);
    expect(latest().navigation.mode).toBe('workspace');
  });

  it('shares state between native Board and Tasks views and sends navigation highlights only to Board', async () => {
    await populateTasks();
    let receiveTasks!: typeof receive;
    const taskMessages = vi.fn(async () => true);
    let disposeTasks!: () => void;
    provider.resolveTasksWebviewView({
      visible: true,
      onDidDispose: (handler: () => void) => {
        disposeTasks = handler;
      },
      webview: {
        options: {},
        html: '',
        postMessage: taskMessages,
        onDidReceiveMessage: (handler: typeof receive) => {
          receiveTasks = handler;
        },
      },
    } as never);
    await receiveTasks({ type: 'load' });
    expect(taskMessages.mock.calls.at(-1)![0].navigation.catalog).toEqual(latest().navigation.catalog);
    await receiveTasks({
      type: 'open-work-item',
      targetId: nestedId,
      listId: 'list',
      cardId: 'card',
      navigateOnly: true,
    });
    expect(latest().navigation.boardId).toBe(nestedId);
    expect(postMessage.mock.calls.at(-1)![0].flashCard).toBeTruthy();
    expect(taskMessages.mock.calls.at(-1)![0].flashCard).toBeUndefined();
    expect(taskMessages.mock.calls.at(-1)![0].navigation.boardId).toBe(nestedId);
    disposeTasks();
    await send({ type: 'refresh-boards' });
    expect(latest().navigation.boardId).toBe(nestedId);
  });

  it('discovers nested boards and skips excluded and symbolic-link directories', () => {
    expect(
      latest()
        .navigation.boards.map((board) => board.id)
        .sort()
    ).toEqual([workspaceId, nestedId].sort());
    expect(mock.workspace.fs.readDirectory.mock.calls.map(([uri]) => uri.toString())).not.toContain(
      'file:///workspace/node_modules'
    );
  });

  it('keeps master breadcrumbs direct while refreshing the workspace task catalog', async () => {
    mock.workspace.fs.readDirectory.mockClear();
    await send({ type: 'switch-board-mode', mode: 'master' });
    await send({ type: 'refresh-boards' });
    expect(
      mock.workspace.fs.readDirectory.mock.calls.every(
        ([uri]) => uri.path.startsWith('/workspace') || uri.path === '/master/.code-kanban-boards'
      )
    ).toBe(true);
    expect(latest().navigation.boards.map((board) => board.id)).toEqual([masterId]);
    const watcher = mock.workspace.createFileSystemWatcher.mock.calls.at(-1) as unknown as [mock.RelativePattern];
    expect(watcher[0].pattern).toBe('master.kanban');
  });

  it('leaves caches untouched when purge confirmation is canceled or dismissed', async () => {
    const before = structuredClone(state.get('code-kanban.discovered-boards'));
    mock.workspace.fs.readDirectory.mockClear();
    mock.window.showWarningMessage.mockResolvedValueOnce(undefined);
    await provider.globalReload();
    expect(mock.window.showWarningMessage).toHaveBeenCalledWith(
      'Purge the board cache and rebuild it?',
      {
        modal: true,
        detail:
          'This clears cached board locations and contents, then scans again. Board files and audit history are preserved.',
      },
      'Purge cache'
    );
    expect(state.get('code-kanban.discovered-boards')).toEqual(before);
    expect(mock.workspace.fs.readDirectory).not.toHaveBeenCalled();
  });
  it('persists discovery across provider reloads and global reload rebuilds without deleting audit history', async () => {
    const stored = state.get('code-kanban.discovered-boards') as { roots: Array<[string, Array<{ id: string }>]> };
    expect(stored.roots[0][1].some((entry) => entry.id === nestedId)).toBe(true);
    const extraId = 'file:///workspace/new.kanban';
    mock.files.set(extraId, text);
    mock.workspace.fs.readDirectory.mockClear();
    await provider.cacheBoard(mock.Uri.parse(extraId) as never);
    expect(mock.workspace.fs.readDirectory).not.toHaveBeenCalled();
    const createdCache = state.get('code-kanban.discovered-boards') as typeof stored;
    expect(createdCache.roots[0][1].some((entry) => entry.id === extraId)).toBe(true);
    const reloaded = new PanelBoardViewProvider(
      {
        extensionUri: mock.Uri.parse('file:///extension'),
        subscriptions,
        workspaceState: {
          get: (key: string) => state.get(key),
          update: async (key: string, value: unknown) => {
            state.set(key, structuredClone(value));
          },
        },
      } as never,
      mock.workspace.createFileSystemWatcher() as never
    );
    const messages = vi.fn(async () => true);
    let receiveReload!: typeof receive;
    reloaded.resolveWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: {
        options: {},
        html: '',
        postMessage: messages,
        onDidReceiveMessage: (handler: typeof receive) => {
          receiveReload = handler;
        },
      },
    } as never);
    mock.workspace.fs.readDirectory.mockClear();
    await receiveReload({ type: 'load' });
    expect(
      mock.workspace.fs.readDirectory.mock.calls.every(
        ([uri]) => uri.toString() === 'file:///master/.code-kanban-boards'
      )
    ).toBe(true);
    expect(messages.mock.calls.at(-1)![0].navigation.boards.some((entry: { id: string }) => entry.id === extraId)).toBe(
      true
    );
    const auditBefore = state.get('code-kanban.audit-journal') as { entries: unknown[] };
    mock.directories.set('file:///workspace', [
      ['.todo.kanban', 1],
      ['new.kanban', 1],
    ]);
    mock.window.showWarningMessage.mockResolvedValueOnce('Purge cache');
    await reloaded.globalReload();
    expect(mock.workspace.fs.readDirectory).toHaveBeenCalled();
    expect(
      messages.mock.calls.at(-1)![0].navigation.boards.some((entry: { id: string }) => entry.id === nestedId)
    ).toBe(false);
    const auditAfter = state.get('code-kanban.audit-journal') as { entries: unknown[] };
    for (const entry of auditBefore.entries) expect(auditAfter.entries).toContainEqual(entry);
    expect(mock.files.get(extraId)).toBe(text);
  });
  it('renders a cold-start board while recursive discovery is still blocked', async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    mock.workspace.fs.readDirectory.mockImplementationOnce(async () => {
      await blocked;
      return [['.todo.kanban', 1]];
    });
    const coldSubscriptions: Array<{ dispose: () => void }> = [];
    const coldProvider = new PanelBoardViewProvider(
      {
        extensionUri: mock.Uri.parse('file:///extension'),
        subscriptions: coldSubscriptions,
        workspaceState: { get: () => undefined, update: async () => undefined },
      } as never,
      mock.workspace.createFileSystemWatcher() as never
    );
    const coldMessages = vi.fn(async () => true);
    let receiveCold!: typeof receive;
    coldProvider.resolveWebviewView({
      visible: true,
      onDidDispose: vi.fn(),
      webview: {
        options: {},
        html: '',
        postMessage: coldMessages,
        onDidReceiveMessage: (handler: typeof receive) => {
          receiveCold = handler;
        },
      },
    } as never);
    const loading = receiveCold({ type: 'load' });
    try {
      await vi.waitFor(() => expect(coldMessages.mock.calls[0]?.[0].text).toBe(text));
      expect(coldMessages.mock.calls[0][0].navigation.catalog).toEqual([]);
    } finally {
      release();
      await loading;
      coldSubscriptions.forEach((subscription) => subscription.dispose());
    }
  });
  it('posts the current workspace board before starting recursive discovery or catalog file reads', async () => {
    postMessage.mockClear();
    mock.workspace.fs.readFile.mockClear();
    mock.workspace.fs.readDirectory.mockImplementationOnce(async () => {
      expect(mock.workspace.fs.readFile).not.toHaveBeenCalled();
      expect(postMessage.mock.calls[0][0].text).toBe(text);
      return [
        ['.todo.kanban', 1],
        ['team', 2],
      ];
    });
    await send({ type: 'load' });
    expect(latest().navigation.boardId).toBe(workspaceId);
  });

  it('automatically retries workspace file access during initial loading', async () => {
    mock.workspace.openTextDocument.mockRejectedValueOnce(new Error('Filesystem starting'));
    await send({ type: 'load' });
    expect(latest().navigation.error).toBeUndefined();
    expect(latest().text).toBe(text);
  });

  it('recovers automatically if a known workspace file becomes readable after initial startup', async () => {
    vi.useFakeTimers();
    mock.workspace.openTextDocument
      .mockRejectedValueOnce(new Error('Filesystem starting'))
      .mockRejectedValueOnce(new Error('Filesystem starting'));
    await send({ type: 'load' });
    expect(latest().navigation.error).toBeDefined();
    await vi.advanceTimersByTimeAsync(250);
    expect(latest().navigation.error).toBeUndefined();
    expect(latest().text).toBe(text);
  });

  it('defaults to Master on load when the workspace board is missing without creating files', async () => {
    mock.files.delete(workspaceId);
    mock.directories.set('file:///workspace', [['team', 2]]);
    await send({ type: 'load' });
    expect(latest().navigation.mode).toBe('master');
    expect(latest().navigation.boardId).toBe(masterId);
    expect(mock.files.has(workspaceId)).toBe(false);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it('creates a missing workspace board from the template when Workspace is clicked without prompting', async () => {
    mock.files.delete(workspaceId);
    mock.directories.set('file:///workspace', [['team', 2]]);
    await send({ type: 'load' });
    const template = buildInitialKanban(['Workspace template']);
    mock.configuration['code-kanban.default-template'] = template;
    await send({ type: 'switch-board-mode', mode: 'workspace' });
    expect(latest().navigation.mode).toBe('workspace');
    expect(latest().navigation.boardId).toBe(workspaceId);
    expect(JSON.parse(mock.files.get(workspaceId)!)).toEqual(template);
    expect(mock.files.get(masterId)).toBe(text);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it('keeps an existing workspace board and never replaces it on Workspace selection', async () => {
    await send({ type: 'switch-board-mode', mode: 'master' });
    await send({ type: 'switch-board-mode', mode: 'workspace' });
    expect(mock.files.get(workspaceId)).toBe(text);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it('does not create a workspace file if its configured template is invalid', async () => {
    mock.files.delete(workspaceId);
    mock.directories.set('file:///workspace', []);
    await send({ type: 'load' });
    mock.configuration['code-kanban.default-template'] = { invalid: true };
    await send({ type: 'switch-board-mode', mode: 'workspace' });
    expect(mock.files.has(workspaceId)).toBe(false);
    expect(latest().navigation.error).toContain('default-template');
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it('cancels remaining workspace discovery when Master is requested', async () => {
    let release!: (entries: Array<[string, number]>) => void;
    mock.workspace.fs.readDirectory.mockClear();
    mock.workspace.fs.readDirectory.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const scan = send({ type: 'refresh-boards' });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    const master = send({ type: 'switch-board-mode', mode: 'master' });
    release([['team', 2]]);
    await Promise.all([scan, master]);
    expect(
      mock.workspace.fs.readDirectory.mock.calls.filter(
        ([uri]) => uri.toString() !== 'file:///master/.code-kanban-boards'
      )
    ).toHaveLength(1);
    expect(latest().navigation.boardId).toBe(masterId);
  });

  it('registers its load handler before HTML can start the webview', async () => {
    let handler: ((message: Message) => Promise<void>) | undefined;
    let startup: Promise<void> | undefined;
    const webview = {
      options: {},
      postMessage,
      onDidReceiveMessage: (callback: typeof receive) => {
        handler = callback;
      },
      set html(_html: string) {
        expect(handler).toBeTypeOf('function');
        startup = handler!({ type: 'load' });
      },
    };
    provider.resolveWebviewView({ visible: true, onDidDispose: vi.fn(), webview } as never);
    await startup;
    expect(latest().navigation.boardId).toBe(workspaceId);
    expect(latest().text).toBe(text);
  });

  it('uses the template for master creation and rejects invalid templates before creating a file', async () => {
    mock.files.delete(masterId);
    await send({ type: 'switch-board-mode', mode: 'master' });
    mock.configuration['code-kanban.default-template'] = { invalid: true };
    mock.window.showInformationMessage.mockResolvedValueOnce('Create');
    await send({ type: 'create-todo-kanban', boardId: masterId });
    expect(mock.files.has(masterId)).toBe(false);
    const template = buildInitialKanban(['Template column']);
    mock.configuration['code-kanban.default-template'] = template;
    mock.window.showInformationMessage.mockResolvedValueOnce('Create');
    await send({ type: 'create-todo-kanban', boardId: masterId });
    expect(JSON.parse(mock.files.get(masterId)!)).toEqual(template);
  });

  it('saves to nested/master files, remembers workspace selection, and rejects stale saves', async () => {
    await send({ type: 'select-board', targetId: nestedId });
    const nested = buildInitialKanban(['Nested edit']);
    await send({ type: 'edit', boardId: nestedId, kanban: nested });
    expect(JSON.parse(mock.files.get(nestedId)!)).toEqual(nested);
    expect(mock.files.get(workspaceId)).toBe(text);
    await send({ type: 'switch-board-mode', mode: 'master' });
    expect(latest().navigation.boardId).toBe(masterId);
    expect(latest().navigation.boards.every((board) => board.id.startsWith('file:///master/'))).toBe(true);
    await send({ type: 'edit', boardId: nestedId, kanban: buildInitialKanban(['Stale']) });
    expect(mock.files.get(masterId)).toBe(text);
    const master = buildInitialKanban(['Master edit']);
    await send({ type: 'edit', boardId: masterId, kanban: master });
    expect(JSON.parse(mock.files.get(masterId)!)).toEqual(master);
    await send({ type: 'switch-board-mode', mode: 'workspace' });
    expect(latest().navigation.boardId).toBe(nestedId);
    expect(JSON.parse(latest().text)).toEqual(nested);
  });

  it('serializes a save before a requested mode switch', async () => {
    let release!: () => void;
    mock.save.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          release = () => resolve(true);
        })
    );
    const update = buildInitialKanban(['Before switch']);
    const save = send({ type: 'edit', boardId: workspaceId, kanban: update });
    const switchBoard = send({ type: 'switch-board-mode', mode: 'master' });
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    await Promise.all([save, switchBoard]);
    expect(JSON.parse(mock.files.get(workspaceId)!)).toEqual(update);
    expect(mock.files.get(masterId)).toBe(text);
    expect(latest().navigation.boardId).toBe(masterId);
  });

  it('preserves external edits instead of overwriting them with stale sidebar contents', async () => {
    // An undismissed notification must not hold the save/navigation queue open.
    mock.window.showErrorMessage.mockImplementationOnce(() => new Promise(() => {}));
    const external = JSON.stringify(buildInitialKanban(['External edit']));
    mock.files.set(workspaceId, external);
    await send({ type: 'edit', boardId: workspaceId, kanban: buildInitialKanban(['Old edit']) });
    expect(mock.files.get(workspaceId)).toBe(external);
    expect(latest().navigation.error).toContain('changed outside');
    expect(latest().text).toBe(external);
  });

  it('does not overwrite malformed boards or create boards just by switching', async () => {
    mock.files.set(nestedId, '{bad json');
    await send({ type: 'select-board', targetId: nestedId });
    expect(latest().navigation.error).toContain('valid Kanban JSON');
    await send({ type: 'edit', boardId: nestedId, kanban: buildInitialKanban(['Overwrite']) });
    expect(mock.files.get(nestedId)).toBe('{bad json');
    mock.files.delete(masterId);
    mock.directories.set('file:///master', []);
    await send({ type: 'switch-board-mode', mode: 'master' });
    expect(latest().navigation.boards[0].exists).toBe(false);
    expect(mock.files.has(masterId)).toBe(false);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it('allows configuring a master file and cancelling the picker without losing navigation', async () => {
    delete mock.configuration['code-kanban.master-board'];
    await send({ type: 'switch-board-mode', mode: 'master' });
    expect(latest().navigation.mode).toBe('workspace');
    mock.window.showQuickPick.mockResolvedValueOnce({ label: 'Use an existing board', action: 'open' });
    mock.window.showOpenDialog.mockResolvedValueOnce([mock.Uri.parse(masterId)]);
    await send({ type: 'configure-master-board' });
    expect(latest().navigation.mode).toBe('master');
    expect(latest().navigation.boardId).toBe(masterId);
  });

  it('stores collapse state separately for each board and rejects arbitrary file selection', async () => {
    await send({ type: 'set-collapse-state', boardId: workspaceId, collapsedLists: { todo: true } });
    await send({ type: 'select-board', targetId: nestedId });
    expect(latest().navigation.collapsedLists).toEqual({});
    await send({ type: 'select-board', targetId: 'file:///outside/private.kanban' });
    expect(latest().navigation.boardId).toBe(nestedId);
    await send({ type: 'select-board', targetId: workspaceId });
    expect(latest().navigation.collapsedLists).toEqual({ todo: true });
  });

  it('does not replace an existing board when asked to create it', async () => {
    await send({ type: 'create-todo-kanban', boardId: workspaceId });
    expect(mock.files.get(workspaceId)).toBe(text);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
  });

  it('creates a missing master only after confirmation and refreshes its discovered entry', async () => {
    delete mock.configuration['code-kanban.default-lists'];
    mock.files.delete(masterId);
    mock.directories.set('file:///master', []);
    await send({ type: 'switch-board-mode', mode: 'master' });
    await send({ type: 'create-todo-kanban', boardId: masterId });
    expect(mock.files.has(masterId)).toBe(false);
    mock.window.showInformationMessage.mockResolvedValueOnce('Create');
    await send({ type: 'create-todo-kanban', boardId: masterId });
    expect(JSON.parse(mock.files.get(masterId)!).lists.map((list: { title: string }) => list.title)).toEqual([
      'Backlog',
      'To Do',
      'Doing',
      'Done',
    ]);
    expect(latest().navigation.boards.find((board) => board.id === masterId)?.exists).toBe(true);
    expect(mock.files.get(workspaceId)).toBe(text);
  });

  it('supports choosing another workspace root without losing the first root selection', async () => {
    mock.workspace.workspaceFolders.push({ uri: mock.Uri.parse('file:///second'), name: 'Second' });
    mock.directories.set('file:///second', [['.todo.kanban', 1]]);
    mock.files.set('file:///second/.todo.kanban', text);
    await send({ type: 'select-board', targetId: nestedId });
    await send({ type: 'switch-workspace-root', rootId: 'file:///second' });
    expect(latest().navigation.boardId).toBe('file:///second/.todo.kanban');
    await send({ type: 'switch-workspace-root', rootId: 'file:///workspace' });
    expect(latest().navigation.boardId).toBe(nestedId);
  });
  it('copies the exact SM reference using the host clipboard', async () => {
    await send({ type: 'copy-work-item-reference', value: 'RITM8176321' });
    expect(mock.env.clipboard.writeText).toHaveBeenCalledWith('RITM8176321');
  });
});
