import { cloud,cloudMessage } from './cloud/bridge';
import { workspaceEntries } from './cloud/migration';
import { TaskUpdateBatch, parseTaskChange, saveTaskChanges, canRebaseTaskChanges } from './taskUpdateBatch';
import { runUserPreference, type PreferenceScope } from './userPreference';
import { crossBoardPreferenceKey, preferenceProgressKey } from './preferenceScopes';
import { openWorkItemBookmark } from './workItemBookmarks';
import { promptWorkItemBookmark } from './bookmarkDialog';
import { openNewAdoStory } from './newAdoStory';
import { applyBoardDefault } from './applyBoardDefault';
import { AuditJournal } from './auditJournal';
import { exportAudit } from './auditExport';
import { masterActionLog, SavedBoardLog } from './actionLog';
import { ensureDefaultLayout } from './defaultLayout';
import { updateAudit, auditOwnerBoard, type AuditState, type AuditBoard } from './auditHistory';
import { moveWorkItem } from './moveWorkItem';
import { appendSelection } from './selectionWorkItems';
import { randomUUID, createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { Buffer } from 'node:buffer';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { type BoardEntry, type BoardNavigation } from './boardNavigation';
import { createDefaultBoard } from './createDefaultBoard';
import { ensureGitignoreEntry } from './ensureGitignoreEntry';
import { fromJson, convertTaskToWorkItem, moveCardAcrossList, type Kanban } from './kanban/models/kanban';
import { indexWorkItems, type WorkItem, type CardTarget, type SidebarSections } from './boardCatalog';
import { buildWebviewHtml, readSidebarSettings } from './webviewHtml';

const DEFAULT_FILENAME = '.todo.kanban';
const EMPTY_BOARD = JSON.stringify({ lists: [], archive: { lists: [], cards: [] }, settings: { labels: [] } });
const SELECTION_KEY = 'code-kanban.sidebar.board-selection';
const BOARD_CACHE_KEY = 'code-kanban.discovered-boards';
const COLLAPSE_KEY = 'code-kanban.sidebar.collapsed-by-board';
const SECTIONS_KEY = 'code-kanban.sidebar.sections';
const DEFAULT_EXCLUDES = ['.git', 'node_modules', '.terraform', '.venv', 'venv', '__pycache__'];
type Selection = {
  mode: 'workspace' | 'master';
  rootId: string;
  workspaceBoards: Record<string, string>;
  masterBoard?: string;
};
type Root = { folder: vscode.Uri; board: vscode.Uri; label: string };
type Message = { type: string; [key: string]: unknown };

export class PanelBoardViewProvider implements vscode.WebviewViewProvider {
  private views = new Map<'board' | 'tasks' | 'taskless' | 'cross-board' | 'audit', vscode.WebviewView>();
  private get currentView(): vscode.WebviewView | undefined {
    return (
      this.views.get('board') ??
      this.views.get('tasks') ??
      this.views.get('taskless') ??
      this.views.get('cross-board') ??
      this.views.get('audit')
    );
  }
  private audit: AuditState;
  private auditJournal: AuditJournal;
  private auditAllBoards = false;
  private boardReady = false;
  private pendingAuditReveal?: CardTarget;
  private selection: Selection;
  private root: Root | undefined;
  private target: vscode.Uri | undefined;
  private boards: BoardEntry[] = [];
  private loadedText: string | undefined;
  private editable = false;
  private warning: string | undefined;
  private pending: Promise<void> = Promise.resolve();
  private rootWatcher: vscode.FileSystemWatcher | undefined;
  private watchedRoot = '';
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private saving = false;
  private layoutCheckedBoard: string | undefined;
  private discoveryGeneration = 0;
  private startupRetries = new Set<ReturnType<typeof setTimeout>>();
  private contentCache = new Map<string, { text: string; board: Kanban }>();
  private catalog: WorkItem[] = [];
  private catalogSummary = { count: 0, errors: [] as string[] };
  private auditSignature: string | undefined;

  private workspaceCatalog = new Map<string, BoardEntry[]>();
  private incompleteRoots = new Set<string>();
  private catalogBoards: BoardEntry[] = [];
  private catalogWatchers: vscode.FileSystemWatcher[] = [];
  private catalogWatchKey = '';
  private sharedBoards: BoardEntry[] = [];
  private sharedWatchers: vscode.FileSystemWatcher[] = [];
  private sharedWatchKey = '';
  private publishedIndexes = new Map<string, string>();
  private sharedIndexDirty = true;
  private sharedDirectory = '';

  private sameBoard(a: string, b: string): boolean {
    return (
      a === b ||
      (process.platform === 'win32' &&
        a.startsWith('file:') &&
        b.startsWith('file:') &&
        a.toLowerCase() === b.toLowerCase())
    );
  }

  public get isVisible(): boolean {
    return [...this.views.values()].some((view) => view.visible);
  }

  constructor(
    private readonly context: vscode.ExtensionContext,
    watcher: vscode.FileSystemWatcher
  ) {
    this.audit = {
      ...(context.workspaceState.get<Omit<AuditState, 'entries'>>('code-kanban.audit-baseline') ?? { boards: [] }),
      entries: [],
    };
    this.auditJournal = new AuditJournal(context.workspaceState);
    this.selection = context.workspaceState.get<Selection>(SELECTION_KEY) ?? {
      mode: 'workspace',
      rootId: '',
      workspaceBoards: {},
    };
    const cached = context.workspaceState.get<{
      signature: string;
      roots: Array<[string, BoardEntry[]]>;
      incomplete?: string[];
    }>(BOARD_CACHE_KEY);
    if (cached?.signature === this.boardCacheSignature() && Array.isArray(cached.roots)) {
      this.workspaceCatalog = new Map(cached.roots);
      this.incompleteRoots = new Set(cached.incomplete ?? []);
    }
    this.listenToWatcher(watcher);
    if(cloud)context.subscriptions.push(cloud.onDidChange(()=>{this.contentCache.clear();this.workspaceCatalog.clear();this.scheduleRefresh(true);}));
    // Give a newly opened Board view priority over the workspace-wide background scan.
    const initialScan = setTimeout(() => {
      this.startupRetries.delete(initialScan);
      if (!this.currentView)
        void this.enqueue(async () => {
          await this.updateCatalog(false);
        });
    }, 1500);
    this.startupRetries.add(initialScan);
    const saveLog = new SavedBoardLog(() => this.masterUri());
    for (const document of vscode.workspace.textDocuments ?? []) saveLog.opened(document);
    const opened = vscode.workspace.onDidOpenTextDocument?.((document) => saveLog.opened(document));
    if (opened) context.subscriptions.push(opened);
    const saved = vscode.workspace.onDidSaveTextDocument?.((document) => {
      void saveLog.saved(document);
      if (!this.saving) this.scheduleRefresh(false);
    });
    if (saved) context.subscriptions.push(saved);
    context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('code-kanban.audit-history.entry-limit') ||
          event.affectsConfiguration('code-kanban.reminder-snooze-minutes') ||
          event.affectsConfiguration('code-kanban.ado-url') ||
          event.affectsConfiguration('code-kanban.master-board') ||
          event.affectsConfiguration('code-kanban.board-search.excluded-folders')
        ) {
          void this.enqueue(async () => {
            if (event.affectsConfiguration('code-kanban.master-board')) {
              this.selection.masterBoard = this.masterUri()?.toString();
            }
            await this.sendUpdate(true);
          });
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void this.enqueue(() => this.sendUpdate(true));
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        saveLog.externallyReloaded(event.document, !!event.contentChanges?.length);
        if (
          !this.saving &&
          this.catalogBoards.some((board) => board.id === event.document.uri.toString()) &&
          event.document.getText() !== this.contentCache.get(event.document.uri.toString())?.text
        )
          this.scheduleRefresh(false);
      }),
      {
        dispose: () => {
          this.rootWatcher?.dispose();
          this.catalogWatchers.forEach((watcher) => watcher.dispose());
          this.sharedWatchers.forEach((watcher) => watcher.dispose());
          clearTimeout(this.refreshTimer);
          for (const timer of this.startupRetries) clearTimeout(timer);
        },
      }
    );
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.resolveSectionView(view, 'board');
  }

  resolveTasksWebviewView(view: vscode.WebviewView): void {
    this.resolveSectionView(view, 'tasks');
  }

  resolveAuditWebviewView(view: vscode.WebviewView): void {
    this.resolveSectionView(view, 'audit');
  }

  resolveCrossBoardWebviewView(view: vscode.WebviewView): void {
    this.resolveSectionView(view, 'cross-board');
  }

  resolveTasklessWebviewView(view: vscode.WebviewView): void {
    this.resolveSectionView(view, 'taskless');
  }

  private resolveSectionView(
    view: vscode.WebviewView,
    section: 'board' | 'tasks' | 'taskless' | 'cross-board' | 'audit'
  ): void {
    // Stop an in-flight background startup scan when the first visible view arrives.
    if (this.views.size === 0) this.discoveryGeneration++;
    this.views.set(section, view);
    const taskBatch = new TaskUpdateBatch(async (changes) => {
      let failure: unknown;
      await this.enqueue(async () => {
        let success = false;
        try {
          if (changes.some((change) => !this.catalogBoards.some((entry) => this.sameBoard(entry.id, change.boardId))))
            throw new Error('The selected board is no longer available.');
          this.saving = true;
          await saveTaskChanges(changes);
          for (const change of changes) this.contentCache.delete(change.boardId);
          if (this.target && changes.some((change) => this.sameBoard(change.boardId, this.target!.toString()))) {
            const document = await vscode.workspace.openTextDocument(this.target);
            this.loadedText = document.getText();
          }
          success = true;
        } catch (error) {
          failure = error;
          void vscode.window.showErrorMessage(`Could not save task changes. They remain queued and will be retried: ${String(error)}`);
        } finally {
          this.saving = false;
        }
        if (success) {
          await this.sendUpdate();
          await view.webview.postMessage({ type: 'task-updates-result', requestIds: changes.map((change) => change.requestId), success });
        }
      });
      if (failure) throw failure;
    });
    view.webview.options = { enableScripts: true, localResourceRoots: [this.context.extensionUri] };
    view.onDidDispose(() => {
      void taskBatch.flush().catch(() => undefined);
      if (this.views.get(section) === view) this.views.delete(section);
      if (section === 'board') this.boardReady = false;
    });
    view.webview.onDidReceiveMessage((message: Message) => {
      if (message.type === 'queue-task-update') {
        try { taskBatch.add(parseTaskChange(message)); }
        catch (error) {
          void vscode.window.showErrorMessage(`Could not queue task changes: ${String(error)}`);
          void view.webview.postMessage({ type: 'task-updates-result', requestIds: [message.requestId], success: false });
        }
        return Promise.resolve();
      }
      if (
        message.type === 'switch-board-mode' ||
        message.type === 'configure-master-board' ||
        message.type === 'switch-workspace-root'
      )
        this.discoveryGeneration++;
      if (message.type === 'load' && section === 'board') this.boardReady = true;
      return taskBatch.flush().then(() => this.enqueue(async () => {
        const started = Date.now();
        const boardId = (message.targetId ?? message.boardId ?? this.target?.toString()) as string | undefined;
        const item = this.catalog.find((item) => item.boardId === boardId && item.card.id === message.cardId);
        const details = {
          action: message.type,
          view: section,
          board: boardId,
          column: { id: message.listId ?? item?.listId },
          workItem: message.cardId ? { id: message.cardId, title: item?.card.title } : undefined,
        };
        void masterActionLog.write(this.masterUri(), [{ event: 'action-start', ...details }]);
        try {
          if (section === 'audit' && message.type === 'load') {
            this.auditAllBoards = false;
            await this.sendUpdate(false, undefined, true, false);
            await this.loadAuditHistory();
            await this.sendUpdate(false, undefined, true, false);
          } else await this.handleMessage(message);
        } catch (error) {
          void masterActionLog.write(this.masterUri(), [
            { event: 'action-error', ...details, error: String(error), durationMs: Date.now() - started },
          ]);
          throw error;
        }
        void masterActionLog.write(this.masterUri(), [
          { event: 'action-finished', ...details, durationMs: Date.now() - started },
        ]);
        if (message.type === 'load' && section === 'board' && this.pendingAuditReveal) {
          const target = this.pendingAuditReveal;
          this.pendingAuditReveal = undefined;
          await this.sendUpdate(false, undefined, true, false, undefined, target);
        }
      })).catch(() => undefined);
    });
    view.onDidChangeVisibility?.(() => {
      if (view.visible) void this.enqueue(() => this.sendUpdate(false, undefined, true));
    });
    // Register the host listener before starting the webview, which immediately sends `load`.
    view.webview.html = buildWebviewHtml(view.webview, this.context.extensionUri, {
      mode: 'sidebar',
      extensionVersion: this.context.extension?.packageJSON.version,
      section,
      ...readSidebarSettings(),
      collapsedLists: {},
    });
  }

  public async openWorkspaceBoardFile(uri: vscode.Uri): Promise<void> {
    let opened = false;
    await this.enqueue(async () => {
      const folders = [...(vscode.workspace.workspaceFolders ?? [])].sort(
        (a, b) => b.uri.path.length - a.uri.path.length
      );
      const folder = folders.find((folder) => {
        const prefix = folder.uri.toString().replace(/\/$/, '') + '/';
        const target = uri.toString();
        return (
          target.startsWith(prefix) ||
          (process.platform === 'win32' &&
            uri.scheme === 'file' &&
            target.toLowerCase().startsWith(prefix.toLowerCase()))
        );
      });
      if (!folder) throw new Error('The board must be inside an open workspace folder.');
      const document = await vscode.workspace.openTextDocument(uri);
      await fromJson(document.getText());
      await this.recordBoard(uri, true);
      this.selection.mode = 'workspace';
      this.selection.rootId = folder.uri.toString();
      this.selection.workspaceBoards[folder.uri.toString()] = uri.toString();
      await this.context.workspaceState.update(SELECTION_KEY, this.selection);
      await this.sendUpdate(false, undefined, true, false);
      opened = true;
    });
    if (!opened) return;
    if (vscode.workspace.getConfiguration().get<string>('code-kanban.activity-bar-mode') !== 'panel')
      await vscode.workspace
        .getConfiguration()
        .update('code-kanban.activity-bar-mode', 'panel', vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('code-kanban.panel-view.focus');
  }

  private boardCacheSignature(): string {
    return JSON.stringify([
      (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.toString()),
      vscode.workspace.getConfiguration().get<string[]>('code-kanban.board-search.excluded-folders') ??
        DEFAULT_EXCLUDES,
    ]);
  }

  private async persistBoardCache(): Promise<void> {
    const cached = {
      signature: this.boardCacheSignature(),
      roots: [...this.workspaceCatalog],
      incomplete: [...this.incompleteRoots],
    };
    if (JSON.stringify(this.context.workspaceState.get(BOARD_CACHE_KEY)) !== JSON.stringify(cached))
      await this.context.workspaceState.update(BOARD_CACHE_KEY, cached);
  }

  private async recordBoard(uri: vscode.Uri, exists: boolean): Promise<void> {
    if (!uri.path.endsWith('.kanban')) return;
    const excluded = new Set(
      vscode.workspace.getConfiguration().get<string[]>('code-kanban.board-search.excluded-folders') ?? DEFAULT_EXCLUDES
    );
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const prefix = folder.uri.toString().replace(/\/$/, '') + '/';
      if (
        !uri.toString().startsWith(prefix) &&
        !(
          process.platform === 'win32' &&
          uri.scheme === 'file' &&
          uri.toString().toLowerCase().startsWith(prefix.toLowerCase())
        )
      )
        continue;
      const relativePath = uri.path.slice(folder.uri.path.replace(/\/$/, '').length + 1);
      if (
        relativePath
          .split('/')
          .slice(0, -1)
          .some((part) => excluded.has(part))
      )
        continue;
      const rootId = folder.uri.toString();
      if (!this.workspaceCatalog.has(rootId)) this.incompleteRoots.add(rootId);
      const entries = (this.workspaceCatalog.get(rootId) ?? []).filter(
        (entry) => !this.sameBoard(entry.id, uri.toString())
      );
      if (exists) entries.push({ id: uri.toString(), relativePath, exists: true });
      this.workspaceCatalog.set(
        rootId,
        entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath))
      );
    }
    this.contentCache.delete(uri.toString());
    await this.persistBoardCache();
  }

  public cacheBoard(uri: vscode.Uri): Promise<void> {
    return this.enqueue(async () => {
      await this.recordBoard(uri, true);
      await this.sendUpdate(false);
    });
  }

  public async globalReload(): Promise<void> {
    const choice = await vscode.window.showWarningMessage(
      'Purge the board cache and rebuild it?',
      {
        modal: true,
        detail:
          'This clears cached board locations and contents, then scans again. Board files and audit history are preserved.',
      },
      'Purge cache'
    );
    if (choice !== 'Purge cache') return;
    void masterActionLog.write(this.masterUri(), [
      { event: 'global-reload', action: 'Clear and rebuild board caches' },
    ]);
    this.discoveryGeneration++;
    return this.enqueue(async () => {
      this.workspaceCatalog.clear();
      this.incompleteRoots.clear();
      this.contentCache.clear();
      this.catalogBoards = [];
      this.catalog = [];
      this.catalogSummary = { count: 0, errors: [] };
      this.auditSignature = undefined;
      await this.context.workspaceState.update(BOARD_CACHE_KEY, undefined);
      await this.sendUpdate(true);
    });
  }

  public newAdoUserStory(): Promise<void> {
    return openNewAdoStory(this.target);
  }

  public async collapseAllColumns(section: 'board' | 'cross-board'): Promise<void> {
    await this.views.get(section)?.webview.postMessage({ type: 'collapse-all-columns' });
  }

  public configureMasterBoard(): Promise<void> {
    return this.enqueue(async () => {
      await this.chooseMasterBoard();
      await this.sendUpdate(true);
    });
  }

  public async captureSelectionTarget(parented = false): Promise<(lines: string[], title?: string) => Promise<void>> {
    await this.enqueue(() => this.sendUpdate());
    const target = this.target;
    if (!target || !this.editable) throw new Error('Select an existing, valid board before adding work items.');
    return (lines, title) =>
      this.enqueue(async () => {
        const document = await vscode.workspace.openTextDocument(target);
        const before = document.getText();
        await fromJson(before);
        // Preserve board fields that are not part of the current decoder.
        const board = JSON.parse(before) as Kanban;
        appendSelection(
          board,
          lines,
          vscode.workspace.getConfiguration().get<string>('code-kanban.default-column') ?? '',
          title,
          parented
        );
        if (document.getText() !== before) throw new Error('The board changed. Please retry adding the selection.');
        this.saving = true;
        try {
          const edit = new vscode.WorkspaceEdit();
          const after = JSON.stringify(board, null, 2);
          edit.replace(target, new vscode.Range(0, 0, document.lineCount, 0), after);
          if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The work items could not be added.');
          try {
            if (!(await document.save())) throw new Error('The work items could not be saved.');
          } catch (error) {
            if (document.getText() === after) {
              const rollback = new vscode.WorkspaceEdit();
              rollback.replace(target, new vscode.Range(0, 0, document.lineCount, 0), before);
              await vscode.workspace.applyEdit(rollback);
            }
            throw error;
          }
          this.contentCache.delete(target.toString());
        } finally {
          this.saving = false;
        }
        await this.sendUpdate();
      });
  }

  public async addWorkItemBookmark(uri: vscode.Uri, position: vscode.Position): Promise<void> {
    return this.addBookmarks(uri, [{ line: position.line, character: position.character }], true);
  }

  public async addTodoBookmarks(uri: vscode.Uri, bookmarks: Array<{ line: number; character: number; title: string }>): Promise<void> {
    if (!bookmarks.length) {
      await vscode.window.showInformationMessage('No TODO items with text were found in the active file.');
      return;
    }
    return this.addBookmarks(uri, bookmarks, false);
  }

  private async addBookmarks(uri: vscode.Uri, bookmarks: Array<{ line: number; character: number; title?: string }>, single: boolean): Promise<void> {
    try {
      await this.enqueue(() => this.sendUpdate());
      const root = this.resolveRoot();
      const target =
        this.target ??
        (root &&
          vscode.Uri.parse(
            this.selection.mode === 'master'
              ? root.board.toString()
              : (this.selection.workspaceBoards[root.folder.toString()] ?? root.board.toString())
          ));
      if (!target) throw new Error('Select an existing board before adding a bookmark.');
      const document = await vscode.workspace.openTextDocument(target);
      const board = await fromJson(document.getText());
      const choices = board.lists.flatMap((list) =>
        list.cards.map((card) => ({
          label: card.title || '(Untitled work item)',
          description: list.title,
          cardId: card.id,
        }))
      );
      if (!choices.length) {
        await vscode.window.showInformationMessage('The selected board has no work items.');
        return;
      }
      const choice = single
        ? await promptWorkItemBookmark(choices, uri, new vscode.Position(bookmarks[0].line, bookmarks[0].character))
        : await vscode.window.showQuickPick(choices, {
            title: 'Add TODO items as bookmarks',
            placeHolder: 'Choose a work item on the selected board',
            matchOnDescription: true,
          });
      if (!choice) return;
      await this.enqueue(async () => {
        const latest = await vscode.workspace.openTextDocument(target);
        const before = latest.getText();
        await fromJson(before);
        const current = JSON.parse(before) as Kanban;
        const matches = current.lists.flatMap((list) => list.cards).filter((card) => card.id === choice.cardId);
        if (matches.length !== 1) throw new Error('The work item was removed or is no longer unique.');
        const card = matches[0];
        card.bookmarks = [
          ...(card.bookmarks ?? []),
          ...bookmarks.map((bookmark) => ({
            id: randomUUID(), uri: uri.toString(), line: bookmark.line, character: bookmark.character,
            title: single && 'title' in choice ? choice.title : bookmark.title,
          })),
        ];
        if (latest.getText() !== before) throw new Error('The board changed. Please retry adding the bookmark.');
        const after = JSON.stringify(current, null, 2);
        this.saving = true;
        try {
          const edit = new vscode.WorkspaceEdit();
          edit.replace(target, new vscode.Range(0, 0, latest.lineCount, 0), after);
          if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The bookmark could not be added.');
          try {
            if (!(await latest.save())) throw new Error('The bookmark could not be saved.');
          } catch (error) {
            if (latest.getText() === after) {
              const rollback = new vscode.WorkspaceEdit();
              rollback.replace(target, new vscode.Range(0, 0, latest.lineCount, 0), before);
              await vscode.workspace.applyEdit(rollback);
            }
            throw error;
          }
          this.contentCache.delete(target.toString());
        } finally {
          this.saving = false;
        }
        await this.sendUpdate();
      });
    } catch (error) {
      void vscode.window.showErrorMessage(`Code Kanban: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    this.pending = this.pending.then(work).catch(async (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Code Kanban: ${message}`);
      // Always release the navigation's loading state, while preserving the file on disk.
      try {
        await this.sendUpdate(false, message);
      } catch {
        /* The view may have been disposed. */
      }
    });
    return this.pending;
  }

  private async handleMessage(message: Message): Promise<void> {
    switch (message.type) {
      case 'cloud-action':case 'cloud-migrate':case 'cloud-open-board':{const next=await cloudMessage(message.type,typeof message.action==='string'?message.action:undefined,this.target,this.root?.folder);if(next&&this.root){if(this.selection.mode==='master')this.selection.masterBoard=next.toString();else this.selection.workspaceBoards[this.root.folder.toString()]=next.toString();}this.workspaceCatalog.clear();this.contentCache.clear();await this.sendUpdate(true);break;}

      case 'user-preference':
      case 'clear-user-preference': {
        const scopes = Array.isArray(message.scopes)
          ? (message.scopes as PreferenceScope[])
          : [
              {
                boardId: typeof message.boardId === 'string' ? message.boardId : (this.target?.toString() ?? ''),
                listIds: typeof message.listId === 'string' ? [message.listId] : undefined,
              },
            ];
        if (
          !scopes.length ||
          scopes.some(
            (scope) =>
              !scope ||
              typeof scope.boardId !== 'string' ||
              !this.catalogBoards.some((board) => this.sameBoard(board.id, scope.boardId)) ||
              (scope.listIds !== undefined &&
                (!Array.isArray(scope.listIds) || scope.listIds.some((id) => typeof id !== 'string')))
          )
        )
          throw new Error('The selected boards are no longer available. Refresh and try again.');
        const sessionKey = typeof message.preferenceColumn === 'string'
          ? crossBoardPreferenceKey(this.selection.mode === 'master' ? (this.masterUri()?.toString() ?? '') : this.selection.rootId, message.preferenceColumn)
          : undefined;
        if (await runUserPreference(scopes, message.type === 'clear-user-preference', this.context.workspaceState, sessionKey)) {
          for (const scope of scopes) this.contentCache.delete(scope.boardId);
          await this.sendUpdate(false);
        } else await this.sendUpdate(false, undefined, true, false);
        break;
      }
      case 'load':
        // Display the known file immediately. Workspace discovery is a second update,
        // and also retries file access if the filesystem was not ready on first load.
        await this.sendUpdate(false, undefined, true, false);
        if (this.selection.mode === 'workspace') {
          await this.sendUpdate(false);
          const targetId = this.target?.toString();
          const view = this.currentView;
          if (!this.editable && targetId)
            for (const delay of [250, 1000]) {
              const timer = setTimeout(() => {
                this.startupRetries.delete(timer);
                void this.enqueue(async () => {
                  if (
                    this.currentView === view &&
                    this.selection.mode === 'workspace' &&
                    this.target?.toString() === targetId &&
                    !this.editable
                  )
                    await this.sendUpdate(true);
                });
              }, delay);
              this.startupRetries.add(timer);
            }
        } else await this.sendUpdate();
        break;
      case 'reload':
      case 'refresh-boards':
        await this.sendUpdate(true);
        break;
      case 'switch-board-mode':
        if (message.mode === 'master' && !this.masterUri() && !(await this.chooseMasterBoard())) {
          await this.sendUpdate();
          break;
        }
        if (message.mode === 'master' || message.mode === 'workspace') this.selection.mode = message.mode;
        if (message.mode === 'workspace') await this.openWorkspaceBoard();
        else await this.sendUpdate(false);
        break;
      case 'configure-master-board':
        await this.chooseMasterBoard();
        await this.sendUpdate(true);
        break;
      case 'switch-workspace-root':
        if (vscode.workspace.workspaceFolders?.some((folder) => folder.uri.toString() === message.rootId)) {
          this.selection.rootId = message.rootId as string;
          this.selection.mode = 'workspace';
        }
        await this.openWorkspaceBoard();
        break;
      case 'select-board': {
        const board = this.boards.find((candidate) => candidate.id === message.targetId);
        if (board && this.root) {
          if (this.selection.mode === 'master') this.selection.masterBoard = board.id;
          else this.selection.workspaceBoards[this.root.folder.toString()] = board.id;
        }
        await this.sendUpdate();
        break;
      }
      case 'new-ado-user-story':
        await openNewAdoStory(this.target);
        break;
      case 'copy-work-item-reference':
        if (typeof message.value === 'string') await vscode.env.clipboard.writeText(message.value);
        break;
      case 'move-work-item':
        if (
          this.target &&
          message.boardId === this.target.toString() &&
          typeof message.listId === 'string' &&
          typeof message.cardId === 'string'
        ) {
          try {
            if (await moveWorkItem(this.target, message.listId, message.cardId)) {
              this.contentCache.clear();
              await this.sendUpdate(false, undefined, true);
              for (const view of this.views.values()) await view.webview.postMessage({ type: 'work-item-moved' });
            }
          } catch (error) {
            void vscode.window.showErrorMessage(`Could not move work item: ${String(error)}`);
          } finally {
            for (const view of this.views.values()) await view.webview.postMessage({ type: 'work-item-move-finished' });
          }
        }
        break;
      case 'edit-source-board':
        await this.persistSourceEdit(message);
        break;
      case 'set-audit-scope':
        this.auditAllBoards = message.allBoards === true;
        await this.loadAuditHistory();
        await this.sendUpdate(this.auditAllBoards, undefined, !this.auditAllBoards);
        break;
      case 'refresh-audit':
        await this.loadAuditHistory();
        await this.sendUpdate(this.auditAllBoards, undefined, !this.auditAllBoards);
        break;
      case 'export-audit':
        if ((message.format === 'json' || message.format === 'csv') && Array.isArray(message.entries)) {
          await exportAudit(message.entries, message.format);
        }
        break;
      case 'reveal-audit-item': {
        const entry = this.audit.entries.find((entry) => entry.id === message.entryId);
        if (!entry?.card) throw new Error('This entry does not reference a work item.');
        const matches = this.catalog.filter((item) => item.card.id === entry.card!.id);
        const owner =
          matches.find((item) => item.boardId === (entry.ownerBoardId ?? auditOwnerBoard(entry, this.audit.entries))) ??
          (matches.length === 1 ? matches[0] : undefined);
        if (!owner) throw new Error('This work item was deleted or its board is no longer available.');
        this.pendingAuditReveal = owner.archived
          ? undefined
          : { listId: owner.listId, cardId: owner.card.id, archived: false, reveal: true };
        await vscode.commands.executeCommand('code-kanban.panel-view.focus');
        await this.openWorkItem({
          type: 'open-work-item',
          targetId: owner.boardId,
          listId: owner.listId,
          cardId: owner.card.id,
          archived: owner.archived,
          navigateOnly: !owner.archived,
          reveal: true,
        });
        if (this.boardReady) this.pendingAuditReveal = undefined;
        break;
      }
      case 'open-source-work-item':
        await vscode.commands.executeCommand('code-kanban.panel-view.focus');
        await this.openWorkItem(message);
        break;
      case 'open-source-window': {
        const item = this.catalogItem(message);
        const workspaceBoardId = this.selection.workspaceBoards[this.selection.rootId] ??
          (this.selection.rootId ? vscode.Uri.joinPath(vscode.Uri.parse(this.selection.rootId), DEFAULT_FILENAME).toString() : undefined);
        if (item.boardId !== workspaceBoardId) {
          await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.joinPath(vscode.Uri.parse(item.boardId), '..'), { forceNewWindow: true });
        }
        break;
      }
      case 'move-source-work-item': {
        const item = this.catalogItem(message);
        try {
          await moveWorkItem(vscode.Uri.parse(item.boardId), item.listId, item.card.id);
        } finally {
          this.contentCache.delete(item.boardId);
          await this.sendUpdate(true);
        }
        break;
      }
      case 'move-source-column':
        await this.moveSourceColumn(message);
        break;
      case 'edit':
        await this.persistEdit(message);
        break;
      case 'open-work-item':
        await this.openWorkItem(message);
        break;
      case 'add-catalog-tasks': {
        const requestId = message.requestId;
        let error: string | undefined;
        try {
          if (typeof requestId !== 'string' || !requestId) throw new Error('A submission identifier is required.');
          await this.addCatalogTasks(message);
        } catch (cause) {
          error = cause instanceof Error ? cause.message : String(cause);
        }
        try {
          await this.sendUpdate();
        } finally {
          // Report the save outcome even if refreshing a different board failed.
          await this.views.get('taskless')?.webview.postMessage({
            type: 'task-batch-result',
            requestId,
            success: error === undefined,
            error,
          });
        }
        break;
      }
      case 'delete-catalog-task':
        await this.convertCatalogTask(message, true);
        break;
      case 'convert-catalog-task':
        await this.convertCatalogTask(message);
        break;
      case 'toggle-catalog-task':
        await this.toggleCatalogTask(message);
        break;
      case 'set-section-state': {
        const sections = message.sections as SidebarSections | undefined;
        if (sections && typeof sections.board === 'boolean' && typeof sections.tasks === 'boolean') {
          await this.context.workspaceState.update(SECTIONS_KEY, { board: sections.board, tasks: sections.tasks });
        }
        break;
      }
      case 'set-collapse-state': {
        if (message.boardId !== this.target?.toString() || !this.target) break;
        const byBoard = this.context.workspaceState.get<Record<string, Record<string, boolean>>>(COLLAPSE_KEY) ?? {};
        await this.context.workspaceState.update(COLLAPSE_KEY, {
          ...byBoard,
          [this.target.toString()]: message.collapsedLists,
        });
        break;
      }
      case 'create-todo-kanban':
        if (message.boardId === this.target?.toString()) await this.createCurrentBoard();
        break;
      case 'board-rendered': {
        if (
          !this.target ||
          !this.editable ||
          message.boardId !== this.target.toString() ||
          this.layoutCheckedBoard === message.boardId
        )
          break;
        this.layoutCheckedBoard = message.boardId as string;
        const document = await vscode.workspace.openTextDocument(this.target);
        this.saving = true;
        let changed = false;
        try {
          changed = await ensureDefaultLayout(document);
        } catch (cause) {
          void vscode.window.showErrorMessage(`Could not check default board layout: ${String(cause)}`);
        } finally {
          this.saving = false;
        }
        if (changed) {
          this.contentCache.delete(this.target.toString());
          await this.sendUpdate();
        }
        break;
      }
      case 'apply-board-default':
      case 'reset-board-default':
      case 'open-board-json': {
        const id = message.targetId;
        const known =
          typeof id === 'string' &&
          (this.boards.some((board) => board.id === id) ||
            this.target?.toString() === id ||
            this.masterUri()?.toString() === id ||
            Object.values(this.selection.workspaceBoards).includes(id) ||
            vscode.workspace.workspaceFolders?.some(
              (folder) => vscode.Uri.joinPath(folder.uri, DEFAULT_FILENAME).toString() === id
            ));
        if (known) {
          if (message.type === 'apply-board-default') {
            await applyBoardDefault(vscode.Uri.parse(id as string));
            void vscode.window.showInformationMessage('Default column template updated.');
          } else if (message.type === 'reset-board-default') {
            const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(id as string));
            this.saving = true;
            try {
              await ensureDefaultLayout(document, true);
            } finally {
              this.saving = false;
            }
            this.contentCache.delete(id as string);
            await this.sendUpdate();
          } else await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.parse(id as string), 'default');
        }
        break;
      }
      case 'open-board-editor':
        if (this.target && message.boardId === this.target.toString()) {
          await vscode.commands.executeCommand('vscode.openWith', this.target, 'code-kanban.edit');
        }
        break;
      case 'open-work-item-bookmark':
        await openWorkItemBookmark(message.uri, message.line, message.character);
        break;
      case 'open':
        if (typeof message.url === 'string') await vscode.env.openExternal(vscode.Uri.parse(message.url));
        break;
      case 'info-message':
        if (typeof message.message === 'string') void vscode.window.showInformationMessage(message.message);
        break;
    }
  }

  private masterUri(): vscode.Uri | undefined {
    const configured = vscode.workspace.getConfiguration().get<string>('code-kanban.master-board')?.trim();
    if (!configured) return undefined;
    const expanded =
      configured.startsWith('~/') || configured.startsWith('~\\')
        ? path.join(homedir(), configured.slice(2))
        : configured;
    if (path.isAbsolute(expanded)) return vscode.Uri.file(expanded);
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(expanded)) return vscode.Uri.parse(expanded);
    const workspace = vscode.workspace.workspaceFolders?.[0];
    return workspace ? vscode.Uri.joinPath(workspace.uri, expanded.replaceAll('\\', '/')) : undefined;
  }

  private async chooseMasterBoard(): Promise<boolean> {
    const action = await vscode.window.showQuickPick(
      [
        { label: 'Use an existing board', action: 'open' },
        { label: 'Choose a new board location', action: 'save' },
      ],
      { title: 'Configure Master Board' }
    );
    if (!action) return false;
    const defaultUri = this.masterUri() ?? vscode.Uri.file(path.join(homedir(), '.master.kanban'));
    const filters = { 'Kanban boards': ['kanban'] };
    const chosen =
      action.action === 'open'
        ? (
            await vscode.window.showOpenDialog({
              title: 'Choose the master board',
              defaultUri,
              filters,
              canSelectFiles: true,
              canSelectFolders: false,
              canSelectMany: false,
            })
          )?.[0]
        : await vscode.window.showSaveDialog({
            title: 'Choose a new master board location',
            saveLabel: 'Use as Master Board',
            defaultUri,
            filters,
          });
    if (!chosen) return false;
    if (!chosen.path.endsWith('.kanban')) throw new Error('Choose a file with the .kanban extension.');
    await vscode.workspace
      .getConfiguration()
      .update(
        'code-kanban.master-board',
        chosen.scheme === 'file' ? chosen.fsPath : chosen.toString(),
        vscode.ConfigurationTarget.Global
      );
    this.selection.mode = 'master';
    this.selection.masterBoard = chosen.toString();
    return true;
  }

  public openCloudWorkspace(uri:vscode.Uri){this.selection.mode='workspace';this.selection.rootId=uri.toString();this.workspaceCatalog.clear();return this.enqueue(()=>this.sendUpdate(true));}
  private resolveRoot(): Root | undefined {
    if (this.selection.mode === 'master') {
      const board = this.masterUri();
      return board ? { folder: vscode.Uri.joinPath(board, '..'), board, label: 'Master Root' } : undefined;
    }
    const folders = vscode.workspace.workspaceFolders ?? [];
    const shared = this.sharedBoards.find(
      (entry) => vscode.Uri.joinPath(vscode.Uri.parse(entry.id), '..').toString() === this.selection.rootId
    );
    const folder =
      folders.find((candidate) => candidate.uri.toString() === this.selection.rootId) ??
      (shared ? { uri: vscode.Uri.parse(this.selection.rootId), name: shared.relativePath } : undefined) ??
      (this.selection.rootId.startsWith('kanban-cloud:')?{uri:vscode.Uri.parse(this.selection.rootId),name:'Cloud boards'}:undefined) ??
      folders[0];
    this.selection.rootId = folder?.uri.toString() ?? '';
    return folder
      ? { folder: folder.uri, board: vscode.Uri.joinPath(folder.uri, DEFAULT_FILENAME), label:folder.uri.scheme==='kanban-cloud'?'Cloud boards':'Workspace Root' }
      : undefined;
  }

  private listenToWatcher(watcher: vscode.FileSystemWatcher): void {
    watcher.onDidChange((uri) => {
      this.contentCache.delete(uri.toString());
      if (this.catalogBoards.some((board) => this.sameBoard(board.id, uri.toString()))) this.scheduleRefresh(false);
    });
    const changed = (uri: vscode.Uri, exists: boolean) => {
      void this.enqueue(async () => {
        await this.recordBoard(uri, exists);
        this.scheduleRefresh(false);
      });
    };
    watcher.onDidCreate((uri) => changed(uri, true));
    watcher.onDidDelete((uri) => changed(uri, false));
  }

  private rescanRequested = false;
  private scheduleRefresh(rescan: boolean): void {
    this.rescanRequested ||= rescan;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      const scan = this.rescanRequested;
      this.rescanRequested = false;
      void this.enqueue(() => this.sendUpdate(scan));
    }, 200);
  }

  private async discover(root: Root): Promise<BoardEntry[] | undefined> {
    if(cloud&&root.folder.scheme==='kanban-cloud')return workspaceEntries(cloud,root.folder,[]);
    const started = Date.now();
    void masterActionLog.write(this.masterUri(), [{ event: 'discovery-start', root: root.folder.toString() }]);
    const generation = this.discoveryGeneration;
    this.warning = undefined;
    const excluded = new Set(
      vscode.workspace.getConfiguration().get<string[]>('code-kanban.board-search.excluded-folders') ?? DEFAULT_EXCLUDES
    );
    const boards: BoardEntry[] = [];
    const directories = [{ uri: root.folder, relative: '' }];
    while (directories.length > 0) {
      if (generation !== this.discoveryGeneration) return;
      const directory = directories.pop()!;
      try {
        const entries = await vscode.workspace.fs.readDirectory(directory.uri);
        if (generation !== this.discoveryGeneration) return;
        for (const [name, type] of entries) {
          // Never follow symbolic links: a linked folder must not escape the selected root or create a cycle.
          if (type & vscode.FileType.SymbolicLink) continue;
          const relativePath = directory.relative ? `${directory.relative}/${name}` : name;
          const uri = vscode.Uri.joinPath(directory.uri, name);
          if (type & vscode.FileType.Directory) {
            if (!excluded.has(name)) directories.push({ uri, relative: relativePath });
          } else if (type & vscode.FileType.File && name.endsWith('.kanban')) {
            boards.push({ id: uri.toString(), relativePath, exists: true });
          }
        }
      } catch {
        this.warning = 'Some folders could not be searched. Use Refresh after checking folder access.';
      }
    }
    const configuredRoot = boards.find(
      (board) =>
        board.id === root.board.toString() ||
        (process.platform === 'win32' &&
          root.board.scheme === 'file' &&
          board.id.toLowerCase() === root.board.toString().toLowerCase())
    );
    if (configuredRoot) root.board = vscode.Uri.parse(configuredRoot.id);
    else {
      let exists = false;
      try {
        const stat = await vscode.workspace.fs.stat(root.board);
        exists = Boolean(stat.type & vscode.FileType.File) && !(stat.type & vscode.FileType.SymbolicLink);
      } catch {
        /* A missing root board remains selectable so the user can create it. */
      }
      boards.push({ id: root.board.toString(), relativePath: root.board.path.split('/').slice(-1)[0], exists });
    }
    void masterActionLog.write(this.masterUri(), [
      {
        event: 'discovery-finished',
        root: root.folder.toString(),
        boardCount: boards.length,
        durationMs: Date.now() - started,
      },
    ]);
    return cloud?workspaceEntries(cloud,root.folder,boards):boards.sort((a,b)=>a.relativePath.localeCompare(b.relativePath));
  }

  private async sendUpdate(
    rescan = false,
    error?: string,
    direct = false,
    allowFallback = true,
    openCard?: CardTarget,
    flashCard?: CardTarget
  ): Promise<void> {
    if (!this.currentView) {
      await this.updateCatalog(rescan);
      return;
    }
    const generation = this.discoveryGeneration;
    const root = this.resolveRoot();
    const rootChanged =
      root?.folder.toString() !== this.root?.folder.toString() ||
      root?.board.toString() !== this.root?.board.toString();

    this.root = root;
    if (root && (this.selection.mode === 'master' || direct)) {
      this.warning = undefined;
      const remembered = this.selection.workspaceBoards[root.folder.toString()];
      const targets = [root.board];
      if (this.selection.mode === 'workspace' && remembered && remembered !== root.board.toString()) {
        const candidate = vscode.Uri.parse(remembered);
        if (
          candidate.scheme === root.folder.scheme &&
          candidate.authority === root.folder.authority &&
          candidate.path.startsWith(`${root.folder.path.replace(/\/$/, '')}/`)
        )
          targets.push(candidate);
      }
      const probed = await Promise.all(
        targets.map(async (uri) => {
          let exists = false;
          try {
            exists = Boolean((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.File);
          } catch {
            /* Missing file. */
          }
          return {
            id: uri.toString(),
            relativePath: uri.path.slice(root.folder.path.replace(/\/$/, '').length + 1),
            exists,
          };
        })
      );
      this.boards = [
        ...(!rootChanged && this.selection.mode === 'workspace'
          ? this.boards.filter((board) => !probed.some((entry) => entry.id === board.id))
          : []),
        ...probed,
      ].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    } else if (root && (rescan || rootChanged || this.boards.length === 0)) {
      const cached = this.workspaceCatalog.get(root.folder.toString());
      const discovered =
        !rescan && cached && !this.incompleteRoots.has(root.folder.toString()) ? cached : await this.discover(root);
      if (generation !== this.discoveryGeneration) return;
      this.boards = discovered ?? [];
      this.workspaceCatalog.set(root.folder.toString(), this.boards);
      this.incompleteRoots.delete(root.folder.toString());
      await this.persistBoardCache();
    }
    if (!root) this.boards = [];
    if(root&&cloud)this.boards=workspaceEntries(cloud,root.folder,this.boards);
    const rootId = root?.folder.toString() ?? '';
    const remembered =
      this.selection.mode === 'master' ? root?.board.toString() : this.selection.workspaceBoards[rootId];
    this.target = root
      ? vscode.Uri.parse(this.boards.find((board) => board.id === (remembered?cloud?.mappedUri(vscode.Uri.parse(remembered)).toString()??remembered:remembered))?.id ?? (cloud?.mappedUri(root.board).toString()??root.board.toString()))
      : undefined;
    if (this.target) {
      if (this.selection.mode === 'master') this.selection.masterBoard = this.target.toString();
      else this.selection.workspaceBoards[rootId] = this.target.toString();
    }
    const watchKey = root
      ? `${this.selection.mode}:${root.folder.toString()}:${this.selection.mode === 'master' ? root.board.toString() : ''}`
      : '';
    if (watchKey !== this.watchedRoot) {
      this.rootWatcher?.dispose();
      this.watchedRoot = watchKey;
      this.rootWatcher = root
        ? vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(
              root.folder,
              this.selection.mode === 'master' ? root.board.path.split('/').slice(-1)[0] : '**/*.kanban'
            )
          )
        : undefined;
      if (this.rootWatcher) this.listenToWatcher(this.rootWatcher);
    }
    await this.context.workspaceState.update(SELECTION_KEY, this.selection);
    let text = EMPTY_BOARD;
    this.loadedText = undefined;
    this.editable = false;
    const selected = this.boards.find((board) => board.id === this.target?.toString());
    if (allowFallback && this.selection.mode === 'workspace' && !error && !selected?.exists) {
      let missing = !this.target;
      if (this.target) {
        try {
          await vscode.workspace.fs.stat(this.target);
        } catch (cause) {
          missing = cause instanceof vscode.FileSystemError && cause.code === 'FileNotFound';
        }
      }
      if (missing) {
        this.selection.mode = 'master';
        await this.sendUpdate(false, undefined, true);
        return;
      }
    }
    if (this.target && selected?.exists) {
      try {
        const document = await vscode.workspace.openTextDocument(this.target);
        text = document.getText();
        await fromJson(text);
        this.loadedText = text;
        this.editable = true;
        if (direct) {
          const board = JSON.parse(text) as Kanban;
          this.contentCache.set(this.target.toString(), { text, board });
          this.catalog = [
            ...this.catalog.filter((item) => item.boardId !== this.target!.toString()),
            ...indexWorkItems(this.target.toString(), selected.relativePath, board),
          ];
          if (!this.catalogBoards.some((entry) => entry.id === this.target!.toString()))
            this.catalogBoards.push(selected);
        }
      } catch (cause) {
        if (
          allowFallback &&
          !error &&
          this.selection.mode === 'workspace' &&
          cause instanceof vscode.FileSystemError &&
          cause.code === 'FileNotFound'
        ) {
          this.selection.mode = 'master';
          await this.sendUpdate(false, undefined, true);
          return;
        }
        error = 'This board could not be read as valid Kanban JSON. Open the file to fix it, then refresh.';
        text = EMPTY_BOARD;
      }
    }
    const byBoard = this.context.workspaceState.get<Record<string, Record<string, boolean>>>(COLLAPSE_KEY) ?? {};
    // The first paint requires only the selected document, not every board in the workspace.
    const indexed = direct ? this.catalogSummary : await this.updateCatalog(rescan);
    if (!direct && this.selection.mode === 'workspace' && root) {
      this.boards = this.workspaceCatalog.get(root.folder.toString()) ?? this.boards;
    }
    if (
      direct &&
      this.views.get('audit')?.visible &&
      this.auditJournal.loadedEntries &&
      this.target &&
      this.editable &&
      this.loadedText
    ) {
      if (!this.auditAllBoards && this.auditJournal.loadedBoardId !== this.target.toString())
        await this.loadAuditHistory();
      await this.recordActiveAudit();
    }
    if (
      this.views.get('audit')?.visible &&
      this.auditJournal.loadedEntries &&
      !this.auditAllBoards &&
      this.auditJournal.loadedBoardId !== this.target?.toString()
    )
      await this.loadAuditHistory();
    const navigation: BoardNavigation = {
      columnColors: Object.fromEntries(
        [...this.contentCache.entries()].map(([id, cached]) => [id, cached.board.lists.map((list) => list.color)])
      ),
      columnCounts: Object.fromEntries(
        [...this.contentCache.entries()].map(([id, cached]) => [
          id,
          cached.board.lists.map((list) => list.cards.length),
        ])
      ),
      workspaceBoardId:
        this.selection.workspaceBoards[this.selection.rootId] ??
        (this.selection.rootId
          ? vscode.Uri.joinPath(vscode.Uri.parse(this.selection.rootId), DEFAULT_FILENAME).toString()
          : undefined),
      masterBoardId: this.masterUri()?.toString(),
      mode: this.selection.mode,
      boardId: this.target?.toString() ?? '',
      rootBoardId: root?(cloud?.mappedUri(root.board).toString()??root.board.toString()):'',
      rootLabel: root?.label ?? 'Workspace Root',
      rootPath: root?.folder.fsPath ?? '',
      boards: this.boards,
      workspaceRoots: (vscode.workspace.workspaceFolders ?? []).map((folder) => ({
        id: folder.uri.toString(),
        label: folder.name,
      })),
      workspaceRootId: this.selection.rootId,
      masterConfigured: Boolean(this.masterUri()),
      collapsedLists:
        byBoard[this.target?.toString() ?? ''] ??
        (this.selection.mode === 'workspace' && this.target?.toString() === root?.board.toString()
          ? (this.context.workspaceState.get<Record<string, boolean>>('code-kanban.sidebar.collapsed-lists') ?? {})
          : {}),
      error,
      warning: this.warning,
      sourceBoards: this.catalogBoards.flatMap((entry) => {
        const cached = this.contentCache.get(entry.id);
        return cached ? [{ id: entry.id, label: entry.relativePath, text: cached.text }] : [];
      }),
      auditAllBoards: this.auditAllBoards,
      auditEntries: this.auditJournal.loadedEntries
        ?.filter(
          (entry) =>
            this.auditAllBoards ||
            entry.boardId === this.target?.toString() ||
            entry.previousBoardId === this.target?.toString()
        )
        .map((entry) => ({ ...entry, ownerBoardId: auditOwnerBoard(entry, this.auditJournal.loadedEntries ?? []) })),
      catalog: this.catalog,
      catalogErrors: indexed.errors,
      catalogBoardCount: indexed.count,
      sections: this.context.workspaceState.get<SidebarSections>(SECTIONS_KEY) ?? { board: false, tasks: false },
    };
    if (!root)
      navigation.error =
        this.selection.mode === 'master'
          ? 'Choose a master board file with the settings button.'
          : 'Open a workspace folder, or switch to a master board.';
    await Promise.all(
      [...this.views.entries()].map(([section, view]) =>
        view.webview.postMessage({
          type: 'update',
          cloud:cloud?.info(this.target),
          preferenceKeys: Object.keys(this.context.workspaceState.get<Record<string, unknown>>(preferenceProgressKey) ?? {}),
          preferenceBoardId: this.target?.toString(),
          checkDefaultLayout:
            section === 'board' && this.editable && this.layoutCheckedBoard !== this.target?.toString() && (!cloud || !!this.target && cloud.canConfigure(this.target)),
          reminderSnoozeMinutes:
            vscode.workspace.getConfiguration().get<number>('code-kanban.reminder-snooze-minutes') ?? 10,
          adoUrl: readSidebarSettings().adoUrl,
          text,
          title: selected?.relativePath ?? '',
          navigation: {
            ...navigation,
            sourceBoards: section === 'cross-board' ? navigation.sourceBoards : undefined,
            auditEntries: section === 'audit' ? navigation.auditEntries : undefined,
          },
          openCard: this.editable && section === 'board' ? openCard : undefined,
          flashCard: this.editable && section === 'board' ? flashCard : undefined,
        })
      )
    );
  }

  private async cachedBoard(id: string, refresh = false): Promise<Kanban> {
    const document = vscode.workspace.textDocuments?.find((doc) => doc.uri.toString() === id);
    const currentText =
      document?.getText() ?? (this.currentView && id === this.target?.toString() ? this.loadedText : undefined);
    const cached = this.contentCache.get(id);
    if (cached && currentText === undefined && !refresh) return cached.board;
    const text = currentText ?? Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.parse(id))).toString('utf8');
    if (cached?.text === text) return cached.board;
    await fromJson(text);
    // Keep all stored fields for search; the decoder is used for validation only.
    const board = JSON.parse(text) as Kanban;
    this.contentCache.set(id, { text, board });
    return board;
  }

  private async sharedCatalog(master: vscode.Uri | undefined, local: BoardEntry[]): Promise<BoardEntry[]> {
    if (!master) return [];
    const directory = vscode.Uri.joinPath(master, '..', '.code-kanban-boards');
    if (this.sharedDirectory !== directory.toString()) {
      this.sharedIndexDirty = true;
      this.sharedDirectory = directory.toString();
      this.publishedIndexes.clear();
    }
    try {
      await vscode.workspace.fs.createDirectory(directory);
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        const root = folder.uri.toString();
        const boards = (this.workspaceCatalog.get(root) ?? []).filter((entry) => entry.exists);
        const content = JSON.stringify({ root, label: folder.name, boards });
        const name = createHash('sha256').update(root).digest('hex') + '.json';
        const uri = vscode.Uri.joinPath(directory, name);
        if (this.publishedIndexes.get(uri.toString()) !== content) {
          let previous = '';
          try {
            previous = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
          } catch {
            /* New index. */
          }
          if (previous !== content) await vscode.workspace.fs.writeFile(uri, Buffer.from(content));
          this.publishedIndexes.set(uri.toString(), content);
        }
      }
      if (!this.sharedIndexDirty)
        return this.sharedBoards.filter((entry) => !local.some((item) => this.sameBoard(item.id, entry.id)));
      const manifests = await vscode.workspace.fs.readDirectory(directory);
      const entries: BoardEntry[] = [];
      for (const [name, type] of manifests) {
        if (!(type & vscode.FileType.File) || !name.endsWith('.json')) continue;
        try {
          const manifest = JSON.parse(
            Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(directory, name))).toString('utf8')
          );
          if (!Array.isArray(manifest.boards) || typeof manifest.label !== 'string') continue;
          for (const board of manifest.boards) {
            if (typeof board.id !== 'string' || typeof board.relativePath !== 'string' || !board.id.endsWith('.kanban'))
              continue;
            if (
              local.some((item) => this.sameBoard(item.id, board.id)) ||
              entries.some((item) => this.sameBoard(item.id, board.id))
            )
              continue;
            const uri = vscode.Uri.parse(board.id);
            if (uri.scheme !== master.scheme || uri.authority !== master.authority) continue;
            try {
              if (!((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.File)) continue;
            } catch {
              continue;
            }
            entries.push({ id: board.id, relativePath: `${manifest.label} / ${board.relativePath}`, exists: true });
          }
        } catch {
          /* Ignore incomplete or invalid indexes. */
        }
      }
      const key = JSON.stringify([directory.toString(), entries.map((entry) => entry.id).sort()]);
      if (key !== this.sharedWatchKey) {
        this.sharedWatchers.forEach((watcher) => watcher.dispose());
        const indexWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(directory, '*.json'));
        const changed = () => {
          this.sharedIndexDirty = true;
          this.scheduleRefresh(false);
        };
        indexWatcher.onDidChange(changed);
        indexWatcher.onDidCreate(changed);
        indexWatcher.onDidDelete(changed);
        this.sharedWatchers = [indexWatcher];
        for (const entry of entries) {
          const uri = vscode.Uri.parse(entry.id);
          const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), uri.path.split('/').slice(-1)[0])
          );
          watcher.onDidChange((changed) => {
            this.contentCache.delete(changed.toString());
            this.scheduleRefresh(false);
          });
          const changed = (uri: vscode.Uri) => {
            this.contentCache.delete(uri.toString());
            this.sharedIndexDirty = true;
            this.scheduleRefresh(false);
          };
          watcher.onDidCreate(changed);
          watcher.onDidDelete(changed);
          this.sharedWatchers.push(watcher);
        }
        this.sharedWatchKey = key;
      }
      this.sharedIndexDirty = false;
      return entries;
    } catch {
      return this.sharedBoards;
    }
  }

  private async updateCatalog(refresh: boolean): Promise<{ count: number; errors: string[] }> {
    const generation = this.discoveryGeneration;
    if (refresh) this.sharedIndexDirty = true;
    const folders = vscode.workspace.workspaceFolders ?? [];
    const master = this.masterUri();
    const watchKey = JSON.stringify([folders.map((folder) => folder.uri.toString()), master?.toString()]);
    if (watchKey !== this.catalogWatchKey) {
      this.catalogWatchers.forEach((watcher) => watcher.dispose());
      this.catalogWatchers = folders.map((folder) =>
        vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder.uri, '**/*.kanban'))
      );
      if (master)
        this.catalogWatchers.push(
          vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.joinPath(master, '..'), master.path.split('/').slice(-1)[0])
          )
        );
      this.catalogWatchers.forEach((watcher) => this.listenToWatcher(watcher));
      this.catalogWatchKey = watchKey;
    }
    const folderIds = new Set(folders.map((folder) => folder.uri.toString()));
    for (const id of this.workspaceCatalog.keys()) if (!folderIds.has(id)) this.workspaceCatalog.delete(id);
    const combined: BoardEntry[] = [];
    for (const folder of folders) {
      const id = folder.uri.toString();
      if (refresh || !this.workspaceCatalog.has(id) || this.incompleteRoots.has(id)) {
        const entries = await this.discover({
          folder: folder.uri,
          board: vscode.Uri.joinPath(folder.uri, DEFAULT_FILENAME),
          label: folder.name,
        });
        if (generation !== this.discoveryGeneration) return this.catalogSummary;
        if (entries) {
          this.workspaceCatalog.set(id, entries);
          this.incompleteRoots.delete(id);
        }
      }
      for (const entry of this.workspaceCatalog.get(id) ?? []) {
        if (entry.exists && !combined.some((existing) => this.sameBoard(existing.id, entry.id)))
          combined.push({
            ...entry,
            relativePath: folders.length > 1 ? `${folder.name}/${entry.relativePath}` : entry.relativePath,
          });
      }
    }
    if (master && !combined.some((entry) => this.sameBoard(entry.id, master.toString()))) {
      try {
        if ((await vscode.workspace.fs.stat(master)).type & vscode.FileType.File)
          combined.push({
            id: master.toString(),
            relativePath: `Master / ${master.path.split('/').slice(-1)[0]}`,
            exists: true,
          });
      } catch {
        /* A missing master contributes no tasks. */
      }
    }
    this.sharedBoards = await this.sharedCatalog(master, combined);
    for (const entry of this.sharedBoards)
      if (!combined.some((existing) => this.sameBoard(existing.id, entry.id))) combined.push(entry);
    if (generation !== this.discoveryGeneration) return this.catalogSummary;
    await this.persistBoardCache();
    this.catalogBoards = combined;
    const entries = combined;
    const validIds = new Set(entries.map((board) => board.id));
    for (const id of this.contentCache.keys()) if (!validIds.has(id)) this.contentCache.delete(id);
    const items: WorkItem[] = [];
    const auditBoards: AuditBoard[] = [];
    const errors: string[] = [];
    let count = 0;
    // Bound concurrent I/O so large workspaces do not read boards one at a time.
    for (let offset = 0; offset < entries.length; offset += 8) {
      if (generation !== this.discoveryGeneration) break;
      const batch = entries.slice(offset, offset + 8);
      const results = await Promise.allSettled(batch.map((entry) => this.cachedBoard(entry.id, refresh)));
      if (generation !== this.discoveryGeneration) return this.catalogSummary;
      results.forEach((result, index) => {
        const entry = batch[index];
        if (result.status === 'fulfilled') {
          const board = result.value;
          items.push(...indexWorkItems(entry.id, entry.relativePath, board));
          auditBoards.push({ id: entry.id, label: entry.relativePath, board });
          count++;
        } else {
          errors.push(entry.relativePath);
          this.contentCache.delete(entry.id);
        }
      });
    }
    // Keep unreadable boards' baselines so a temporary read failure cannot create false deletions.
    const unavailable = this.audit.boards.filter(
      (old) => entries.some((entry) => entry.id === old.id) && !auditBoards.some((board) => board.id === old.id)
    );
    const limit = vscode.workspace.getConfiguration().get<number>('code-kanban.audit-history.entry-limit', 1000);
    const signature = JSON.stringify([
      limit,
      auditBoards.map((board) => [board.id, board.label, this.contentCache.get(board.id)?.text]),
      unavailable.map((board) => board.id),
    ]);
    if (signature !== this.auditSignature) {
      const nextAudit = updateAudit(
        { ...this.audit, entries: [] },
        [...auditBoards, ...unavailable],
        new Date().toISOString(),
        limit
      );
      await this.auditJournal.append(nextAudit.entries, limit);
      const baseline = { initialized: nextAudit.initialized, boards: nextAudit.boards };
      await this.context.workspaceState.update('code-kanban.audit-baseline', baseline);
      this.audit = { ...baseline, entries: this.auditJournal.loadedEntries ?? [] };
      this.auditSignature = signature;
    }
    this.catalog = items;
    this.catalogSummary = { count, errors };
    return this.catalogSummary;
  }

  private async recordActiveAudit(): Promise<void> {
    if (!this.target || !this.loadedText) return;
    const id = this.target.toString();
    const board = JSON.parse(this.loadedText) as Kanban;
    const previous = this.audit.boards.find((entry) => entry.id === id);
    if (previous && JSON.stringify(previous.board) === JSON.stringify(board)) return;
    const observed: AuditBoard = { id, label: this.boards.find((entry) => entry.id === id)?.relativePath ?? id, board };
    const limit = vscode.workspace.getConfiguration().get<number>('code-kanban.audit-history.entry-limit', 1000);
    const next = updateAudit(
      { ...this.audit, entries: [] },
      [...this.audit.boards.filter((entry) => entry.id !== id), observed],
      new Date().toISOString(),
      limit
    );
    await this.auditJournal.append(next.entries, limit);
    const baseline = { initialized: next.initialized, boards: next.boards };
    await this.context.workspaceState.update('code-kanban.audit-baseline', baseline);
    this.audit = { ...baseline, entries: this.auditJournal.loadedEntries ?? [] };
    this.auditSignature = undefined;
  }

  private async loadAuditHistory(): Promise<void> {
    const limit = vscode.workspace.getConfiguration().get<number>('code-kanban.audit-history.entry-limit', 1000);
    this.audit.entries = await this.auditJournal.load(
      limit,
      this.auditAllBoards ? undefined : (this.target?.toString() ?? '')
    );
  }

  private catalogItem(message: Message): WorkItem {
    const item = this.catalog.find(
      (entry) =>
        entry.boardId === message.targetId &&
        entry.listId === message.listId &&
        entry.card.id === message.cardId &&
        entry.archived === (message.archived === true)
    );
    if (!item || !this.catalogBoards.some((board) => board.id === item.boardId && board.exists)) {
      throw new Error('This work item is no longer in the cached boards. Refresh and try again.');
    }
    return item;
  }

  private async openWorkItem(message: Message): Promise<void> {
    const item = this.catalogItem(message);
    const uri = vscode.Uri.parse(item.boardId);
    await vscode.workspace.fs.stat(uri);
    const document = await vscode.workspace.openTextDocument(uri);
    const latest = indexWorkItems(item.boardId, item.boardLabel, await fromJson(document.getText()));
    const candidates = latest.filter((entry) => entry.card.id === item.card.id && entry.archived === item.archived);
    const found =
      candidates.find((entry) => entry.listId === item.listId) ?? (candidates.length === 1 ? candidates[0] : undefined);
    if (!found) throw new Error('The work item was removed. Refresh and try again.');
    const workspaceFolder = (vscode.workspace.workspaceFolders ?? []).find((folder) =>
      this.workspaceCatalog
        .get(folder.uri.toString())
        ?.some((board) => board.exists && this.sameBoard(board.id, item.boardId))
    );
    if (workspaceFolder) {
      this.selection.mode = 'workspace';
      this.selection.rootId = workspaceFolder.uri.toString();
      this.selection.workspaceBoards[workspaceFolder.uri.toString()] = item.boardId;
    } else if (this.sharedBoards.some((board) => this.sameBoard(board.id, item.boardId))) {
      this.selection.mode = 'workspace';
      this.selection.rootId = vscode.Uri.joinPath(uri, '..').toString();
      this.selection.workspaceBoards[this.selection.rootId] = item.boardId;
    } else if (this.masterUri() && this.sameBoard(this.masterUri()!.toString(), item.boardId)) {
      this.selection.mode = 'master';
    } else
      throw new Error('This board is no longer part of the workspace or configured master. Refresh and try again.');
    await this.sendUpdate(
      false,
      undefined,
      false,
      true,
      message.navigateOnly === true
        ? undefined
        : {
            listId: found.listId,
            cardId: found.card.id,
            archived: found.archived,
          },
      message.navigateOnly === true
        ? {
            listId: found.listId,
            cardId: found.card.id,
            archived: found.archived,
            ...(message.reveal === true ? { reveal: true } : {}),
          }
        : undefined
    );
  }

  private async addCatalogTasks(message: Message): Promise<void> {
    if (message.archived === true) throw new Error('Archived work items are read-only. Restore the work item first.');
    if (
      !Array.isArray(message.titles) ||
      !message.titles.length ||
      message.titles.some((title) => typeof title !== 'string' || !title.trim())
    )
      throw new Error('Enter at least one nonempty task title.');
    const candidates = this.catalog.filter(
      (item) => item.boardId === message.targetId && item.card.id === message.cardId && !item.archived
    );
    const published =
      candidates.find((item) => item.listId === message.listId) ??
      (candidates.length === 1 ? candidates[0] : undefined);
    if (!published) throw new Error('This work item is no longer in the cached boards. Refresh and try again.');
    const item = this.catalogItem({ ...message, listId: published.listId, archived: false });
    const uri = vscode.Uri.parse(item.boardId);
    await vscode.workspace.fs.stat(uri);
    const document = await vscode.workspace.openTextDocument(uri);
    const before = document.getText();
    await fromJson(before);
    const board = JSON.parse(before) as Kanban;
    const cards = board.lists.flatMap((list) => list.cards).filter((card) => card.id === item.card.id);
    if (cards.length !== 1)
      throw new Error('The work item moved, was archived or removed, or has a duplicate ID. Refresh and try again.');
    const card = cards[0];
    card.checkboxes.push(
      ...(message.titles as string[]).map((title) => ({ id: randomUUID(), title: title.trim(), checked: false }))
    );
    if (document.getText() !== before) throw new Error('The board changed while adding tasks. Please try again.');
    const after = JSON.stringify(board, null, 2);
    this.saving = true;
    try {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), after);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The tasks could not be added.');
      try {
        if (!(await document.save())) throw new Error('The tasks could not be saved.');
      } catch (error) {
        if (document.getText() === after) {
          const rollback = new vscode.WorkspaceEdit();
          rollback.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), before);
          await vscode.workspace.applyEdit(rollback);
        }
        throw error;
      }
      this.contentCache.delete(item.boardId);
    } finally {
      this.saving = false;
    }
  }

  private async convertCatalogTask(message: Message, deleting = false): Promise<void> {
    const item = this.catalogItem(message);
    if (item.archived)
      throw new Error('Archived work items are read-only. Restore the work item before editing its tasks.');
    if (typeof message.taskId !== 'string') throw new Error('A task identifier is required.');
    const uri = vscode.Uri.parse(item.boardId);
    await vscode.workspace.fs.stat(uri);
    const document = await vscode.workspace.openTextDocument(uri);
    const before = document.getText();
    await fromJson(before);
    const board = JSON.parse(before) as Kanban;
    let updated;
    if (deleting) {
      const matches = board.lists.flatMap((list) => list.cards).filter((card) => card.id === item.card.id);
      const card = matches.length === 1 ? matches[0] : undefined;
      if (!card?.checkboxes.some((task) => task.id === message.taskId))
        throw new Error('This task moved or was removed. Refresh and try again.');
      card.checkboxes = card.checkboxes.filter((task) => task.id !== message.taskId);
      updated = board.lists;
    } else updated = convertTaskToWorkItem(board.lists, item.card.id, message.taskId as string);
    if (!deleting && updated === board.lists)
      throw new Error('This task was removed or cannot be converted. Refresh and try again.');
    const text = JSON.stringify({ ...board, lists: updated }, null, 2);
    if (document.getText() !== before) throw new Error('The board changed while updating the task. Please try again.');
    this.saving = true;
    try {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), text);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The task change could not be applied.');
      try {
        if (!(await document.save())) throw new Error('The task change could not be saved.');
      } catch (error) {
        if (document.getText() === text) {
          const rollback = new vscode.WorkspaceEdit();
          rollback.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), before);
          await vscode.workspace.applyEdit(rollback);
        }
        throw error;
      }
      this.contentCache.delete(item.boardId);
    } finally {
      this.saving = false;
    }
    await this.sendUpdate();
  }

  private async toggleCatalogTask(message: Message): Promise<void> {
    const item = this.catalogItem(message);
    if (item.archived)
      throw new Error('Archived work items are read-only. Restore the work item before editing its tasks.');
    if (typeof message.completed !== 'boolean') throw new Error('A task completion value is required.');
    const uri = vscode.Uri.parse(item.boardId);
    await vscode.workspace.fs.stat(uri);
    const document = await vscode.workspace.openTextDocument(uri);
    const before = document.getText();
    await fromJson(before);
    const board = JSON.parse(before) as Kanban;
    const card = board.lists.find((list) => list.id === item.listId)?.cards.find((card) => card.id === item.card.id);
    const task = card?.checkboxes.find((task) => task.id === message.taskId);
    if (!task) throw new Error('This task moved or was removed. Refresh and try again.');
    task.checked = message.completed;
    const text = JSON.stringify(board, null, 2);
    if (document.getText() !== before) throw new Error('The board changed while updating the task. Please try again.');
    this.saving = true;
    try {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), text);
      if (!(await vscode.workspace.applyEdit(edit)) || !(await document.save()))
        throw new Error('The task could not be saved.');
      this.contentCache.delete(item.boardId);
    } finally {
      this.saving = false;
    }
    await this.sendUpdate();
  }

  private async persistSourceEdit(message: Message): Promise<void> {
    if (typeof message.boardId !== 'string' || typeof message.baseText !== 'string')
      throw new Error('A source board and version are required.');
    if (!this.catalogBoards.some((entry) => entry.id === message.boardId && entry.exists))
      throw new Error('The source board is no longer available. Refresh and try again.');
    const uri = vscode.Uri.parse(message.boardId);
    const document = await vscode.workspace.openTextDocument(uri);
    const before = document.getText();
    if (before !== message.baseText && !canRebaseTaskChanges(message.baseText, before, message.kanban as Kanban))
      throw new Error('The source board changed. It has been reloaded; please retry.');
    await fromJson(before);
    const original = JSON.parse(before) as Kanban;
    const proposed = message.kanban as Kanban;
    const after = JSON.stringify({ ...original, ...proposed }, null, 2);
    await fromJson(after);
    if (document.getText() !== before) throw new Error('The source board changed. Please retry.');
    this.saving = true;
    try {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), after);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The source board could not be updated.');
      try {
        if (!(await document.save())) throw new Error('The source board could not be saved.');
      } catch (error) {
        if (document.getText() === after) {
          const rollback = new vscode.WorkspaceEdit();
          rollback.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), before);
          await vscode.workspace.applyEdit(rollback);
        }
        throw error;
      }
      this.contentCache.delete(message.boardId);
    } finally {
      this.saving = false;
    }
    await this.sendUpdate();
  }

  private async moveSourceColumn(message: Message): Promise<void> {
    const item = this.catalogItem(message);
    if (item.archived) throw new Error('Archived work items are read-only.');
    const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(item.boardId));
    const before = document.getText();
    await fromJson(before);
    const board = JSON.parse(before) as Kanban;
    const source = board.lists.find((list) => list.id === item.listId);
    const card = source?.cards.find((card) => card.id === item.card.id);
    const target = board.lists.find((list) => list.title.trim().toLowerCase() === message.column);
    if (!source || !card || !target) throw new Error('This source board does not contain that column.');
    board.lists = moveCardAcrossList(
      board.lists,
      source.id,
      source.cards.indexOf(card),
      target.id,
      typeof message.index === 'number' ? Math.max(0, message.index) : target.cards.length,
      board.archive.cards
    );
    await this.persistSourceEdit({ type: 'edit-source-board', boardId: item.boardId, baseText: before, kanban: board });
  }

  private async persistEdit(message: Message): Promise<void> {
    // Reject delayed saves from another board, even when the user switches during an async operation.
    if (!this.target || !this.editable || message.boardId !== this.target.toString()) return;
    const text = JSON.stringify(message.kanban, null, 2);
    await fromJson(text);
    const document = await vscode.workspace.openTextDocument(this.target);
    if (document.getText() !== this.loadedText) {
      throw new Error('The board changed outside the sidebar. It has been reloaded; please retry your edit.');
    }
    if (document.getText() === text) return;
    this.saving = true;
    try {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
      if (!(await vscode.workspace.applyEdit(edit)) || !(await document.save()))
        throw new Error('The board could not be saved.');
      this.loadedText = text;
      this.contentCache.delete(document.uri.toString());
    } finally {
      this.saving = false;
    }
    // Document change events are suppressed during our save; update both views explicitly.
    await this.sendUpdate();
  }

  private async openWorkspaceBoard(): Promise<void> {
    if (this.selection.mode !== 'workspace') {
      await this.sendUpdate();
      return;
    }
    await this.sendUpdate(true, undefined, false, false);
    if (this.target && !this.boards.find((board) => board.id === this.target?.toString())?.exists) {
      await this.createCurrentBoard(false);
    }
  }

  private async createCurrentBoard(confirm = true): Promise<void> {
    const target = this.target;
    if (!target) return;
    try {
      await vscode.workspace.fs.stat(target);
      await this.sendUpdate(true);
      return;
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') throw error;
    }
    const choice = confirm
      ? await vscode.window.showInformationMessage(
          `Create Kanban board at ${target.fsPath}?`,
          { modal: true },
          'Create'
        )
      : 'Create';
    if (choice !== 'Create') return;
    // Check again after the dialog; never replace a board created while confirmation was open.
    try {
      await vscode.workspace.fs.stat(target);
      await this.sendUpdate(true);
      return;
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') throw error;
    }
    const initial = await createDefaultBoard();
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, '..'));
    const edit = new vscode.WorkspaceEdit();
    edit.createFile(target, { overwrite: false });
    edit.insert(target, new vscode.Position(0, 0), JSON.stringify(initial, null, 2));
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The board could not be created.');
    if (!(await (await vscode.workspace.openTextDocument(target)).save()))
      throw new Error('The new board could not be saved.');
    await this.recordBoard(target, true);
    if (
      this.selection.mode === 'workspace' &&
      this.root &&
      vscode.workspace.getConfiguration().get<boolean>('code-kanban.gitignore-todo') !== false
    ) {
      await ensureGitignoreEntry(this.root.folder.fsPath, '*.kanban');
    }
    await this.sendUpdate(false);
  }
}
