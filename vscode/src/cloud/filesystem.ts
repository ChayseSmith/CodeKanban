import * as vscode from 'vscode';
import { canonical, fromExtension, toExtension, clone, type Json, type Records } from './model';
import type { CloudService } from './service';
const INDEX = { lists: [], archive: { lists: [], cards: [] }, settings: { labels: [] } };
export class CloudFileSystem implements vscode.FileSystemProvider, vscode.Disposable {
  private emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.emitter.event;
  private subscription: vscode.Disposable;
  private previous = new Map<string, string>();
  private modified = new Map<string, number>();
  private baselines = new Map<string, { board: Json; records: Records }>();
  constructor(readonly service: CloudService) {
    this.subscription = service.onDidChange(() => {
      const changes: vscode.FileChangeEvent[] = [],
        next = new Map<string, string>();
      for (const [key, board] of service.boards()) {
        const uri = service.uri(key),
          id = uri.toString(),
          text = JSON.stringify(toExtension(board), null, 2);
        next.set(id, text);
        if (this.previous.get(id) !== text) {
          this.modified.set(id, Math.max(Date.now(), (this.modified.get(id) ?? 0) + 1));
          changes.push({
            type: this.previous.has(id) ? vscode.FileChangeType.Changed : vscode.FileChangeType.Created,
            uri,
          });
        }
      }
      for (const id of this.previous.keys())
        if (!next.has(id)) changes.push({ type: vscode.FileChangeType.Deleted, uri: vscode.Uri.parse(id) });
      this.previous = next;
      if (changes.length) this.emitter.fire(changes);
    });
  }
  private validate(uri: vscode.Uri) {
    if (uri.authority !== this.service.uid())
      throw vscode.FileSystemError.NoPermissions('Sign in to this cloud account first.');
  }
  watch() {
    return new vscode.Disposable(() => undefined);
  }
  stat(uri: vscode.Uri): vscode.FileStat {
    this.validate(uri);
    if (uri.path === '/' || uri.path === '/boards')
      return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
    if (uri.path === '/.todo.kanban')
      return {
        type: vscode.FileType.File,
        ctime: 0,
        mtime: 0,
        size: JSON.stringify(INDEX).length,
        permissions: vscode.FilePermission.Readonly,
      };
    const key = this.service.key(uri),
      board = this.service.get(key);
    return {
      type: vscode.FileType.File,
      ctime: 0,
      mtime: this.modified.get(uri.toString()) ?? Date.now(),
      size: Buffer.byteLength(JSON.stringify(toExtension(board))),
      ...(this.service.writable(key) ? {} : { permissions: vscode.FilePermission.Readonly }),
    };
  }
  readDirectory(uri: vscode.Uri): [string, vscode.FileType][] {
    this.validate(uri);
    if (uri.path === '/')
      return [
        ['.todo.kanban', vscode.FileType.File],
        ['boards', vscode.FileType.Directory],
      ];
    if (uri.path === '/boards')
      return [...this.service.boards().keys()].map((key) => [
        encodeURIComponent(key) + '.kanban',
        vscode.FileType.File,
      ]);
    throw vscode.FileSystemError.FileNotFound();
  }
  readFile(uri: vscode.Uri): Uint8Array {
    this.validate(uri);
    if (uri.path === '/.todo.kanban') return Buffer.from(JSON.stringify(INDEX, null, 2));
    const key = this.service.key(uri),
      snapshot = this.service.snapshot(key),
      open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
    if (!open?.isDirty) this.baselines.set(uri.toString(), snapshot);
    return Buffer.from(JSON.stringify(toExtension(snapshot.board), null, 2));
  }
  async writeFile(uri: vscode.Uri, content: Uint8Array) {
    this.validate(uri);
    if (uri.path === '/.todo.kanban')
      throw vscode.FileSystemError.NoPermissions('Choose a cloud board from the breadcrumbs.');
    const key = this.service.key(uri),
      base = this.baselines.get(uri.toString()) ?? this.service.snapshot(key),
      source = JSON.parse(Buffer.from(content).toString('utf8'));
    if (!Array.isArray(source.lists) || !source.archive || !source.settings) throw new Error('Invalid Kanban JSON.');
    const board = fromExtension(source, base.board, 'vscode-' + this.service.uid());
    await this.service.write(key, base.board, board, base.records);
    this.baselines.set(uri.toString(), this.service.snapshot(key));
  }
  createDirectory() {
    throw vscode.FileSystemError.NoPermissions('Cloud hierarchy comes from nested board relationships.');
  }
  delete() {
    throw vscode.FileSystemError.NoPermissions(
      'Delete cloud boards from the Android app; direct filesystem deletion is disabled.'
    );
  }
  rename() {
    throw vscode.FileSystemError.NoPermissions(
      'Cloud board IDs and hierarchy cannot be changed by renaming a virtual file.'
    );
  }
  dispose() {
    this.subscription.dispose();
    this.emitter.dispose();
  }
}
