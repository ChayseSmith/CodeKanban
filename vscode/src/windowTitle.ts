import { Buffer } from 'node:buffer';
import * as vscode from 'vscode';
import { fromJson, type Kanban } from './kanban/models/kanban';

const STATE_KEY = 'code-kanban.window-title-owner';
const COLUMN_SETTING = 'code-kanban.window-title-bar-column';
type TitleState = { base?: string; applied: string };

export function soleWorkItemTitle(board: Kanban, columnName: string): string | undefined {
  const name = columnName.trim().toLocaleLowerCase();
  if (!name) return undefined;
  const columns = board.lists.filter((list) => list.title.trim().toLocaleLowerCase() === name);
  if (columns.length !== 1 || columns[0].cards.length !== 1) return undefined;
  // Work-item text is literal, rather than another VS Code title template.
  return columns[0].cards[0].title.replace(/\s+/g, ' ').replace(/\$\{/g, '$ {').trim() || undefined;
}

/** Owns only a workspace window.title override, and restores its previous value. */
export class WindowTitleController implements vscode.Disposable {
  private pending: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private disposal: Promise<void> | undefined;
  private listeners: vscode.Disposable[];

  constructor(
    private readonly context: vscode.ExtensionContext,
    watcher: vscode.FileSystemWatcher
  ) {
    const boardChanged = (uri: vscode.Uri) => {
      const board = this.boardUri();
      if (board && this.sameUri(uri, board)) this.schedule();
    };
    this.listeners = [
      watcher.onDidChange(boardChanged),
      watcher.onDidCreate(boardChanged),
      watcher.onDidDelete(boardChanged),
      vscode.workspace.onDidChangeTextDocument((event) => boardChanged(event.document.uri)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.schedule()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(COLUMN_SETTING) || event.affectsConfiguration('window.title')) this.schedule();
      }),
    ];
  }

  private boardUri(): vscode.Uri | undefined {
    const folder = vscode.workspace.workspaceFolders?.[0];
    return folder ? vscode.Uri.joinPath(folder.uri, '.todo.kanban') : undefined;
  }

  private sameUri(a: vscode.Uri, b: vscode.Uri): boolean {
    return (
      a.toString() === b.toString() ||
      (process.platform === 'win32' &&
        a.scheme === 'file' &&
        b.scheme === 'file' &&
        a.toString().toLowerCase() === b.toString().toLowerCase())
    );
  }

  private schedule(): void {
    if (this.disposed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.refresh();
    }, 100);
  }

  refresh(): Promise<void> {
    this.pending = this.pending
      .then(() => (this.disposed ? undefined : this.update()))
      .catch((error) => console.error('Code Kanban: could not update window title', error));
    return this.pending;
  }

  private async update(): Promise<void> {
    const column = vscode.workspace.getConfiguration().get<string>(COLUMN_SETTING)?.trim() ?? '';
    const uri = this.boardUri();
    let title: string | undefined;
    if (column && uri) {
      try {
        const open = vscode.workspace.textDocuments?.find((document) => this.sameUri(document.uri, uri));
        const text = open?.getText() ?? Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
        title = soleWorkItemTitle(await fromJson(text), column);
      } catch {
        /* Missing or invalid boards do not keep a stale work-item title. */
      }
    }
    const config = vscode.workspace.getConfiguration('window');
    const inspected = config.inspect<string>('title');
    if (!inspected) return;
    let state = this.context.workspaceState.get<TitleState>(STATE_KEY);
    const current = inspected.workspaceValue;
    // Respect a title format edited outside this controller while it was active.
    if (state && current !== state.applied) {
      state = undefined;
      await this.context.workspaceState.update(STATE_KEY, undefined);
    }
    if (!title) {
      await this.restore();
      return;
    }
    const base = state ? state.base : current;
    const inherited =
      inspected.globalValue ??
      inspected.defaultValue ??
      '${activeEditorShort}${separator}${rootName}${separator}${appName}';
    const applied = `${title} — ${base ?? inherited}`;
    if (state?.applied === applied && current === applied) return;
    await this.context.workspaceState.update(STATE_KEY, { base, applied } satisfies TitleState);
    if (current !== applied) await config.update('title', applied, vscode.ConfigurationTarget.Workspace);
  }

  private async restore(): Promise<void> {
    const state = this.context.workspaceState.get<TitleState>(STATE_KEY);
    if (!state) return;
    const config = vscode.workspace.getConfiguration('window');
    if (config.inspect<string>('title')?.workspaceValue === state.applied)
      await config.update('title', state.base, vscode.ConfigurationTarget.Workspace);
    await this.context.workspaceState.update(STATE_KEY, undefined);
  }

  dispose(): Promise<void> {
    if (!this.disposal) {
      this.disposed = true;
      clearTimeout(this.timer);
      this.listeners.forEach((listener) => listener.dispose());
      this.disposal = this.pending.then(() => this.restore());
    }
    return this.disposal;
  }
}
