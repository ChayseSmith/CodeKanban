import { posix } from 'node:path';
import { vi } from 'vitest';

export class Uri {
  constructor(private readonly value: URL) {}
  static from(value:{scheme:string;authority?:string;path?:string}){return Uri.parse(value.scheme+'://'+(value.authority??'')+(value.path??'/'));}
  static parse(value: string) {
    return new Uri(new URL(value));
  }
  static file(value: string) {
    return Uri.parse(`file://${value.startsWith('/') ? '' : '/'}${value.replaceAll('\\', '/')}`);
  }
  static joinPath(uri: Uri, ...parts: string[]) {
    const url = new URL(uri.toString());
    url.pathname = posix.join(url.pathname, ...parts);
    return new Uri(url);
  }
  get path() {
    return decodeURIComponent(this.value.pathname);
  }
  get fsPath() {
    return this.path;
  }
  get scheme() {
    return this.value.protocol.slice(0, -1);
  }
  get authority() {
    return this.value.host;
  }
  toString() {
    return this.value.href;
  }
}
export const FileType = { File: 1, Directory: 2, SymbolicLink: 64 };
export const FilePermission={Readonly:1};export const FileChangeType={Changed:1,Created:2,Deleted:3};
export class EventEmitter<T>{private listeners=new Set<(value:T)=>void>();event=(listener:(value:T)=>void)=>{this.listeners.add(listener);return {dispose:()=>this.listeners.delete(listener)}};fire(value:T){for(const listener of this.listeners)listener(value)}dispose(){this.listeners.clear()}}
export class Disposable{constructor(private callback:()=>void){}dispose(){this.callback()}}
export class FileSystemError extends Error {
  static FileNotFound(message?:string){const error=new FileSystemError('FileNotFound');if(message)error.message=message;return error;}
  static NoPermissions(message?:string){const error=new FileSystemError('NoPermissions');if(message)error.message=message;return error;}
  constructor(public code: string) {
    super(code);
  }
}
export class RelativePattern {
  constructor(
    public base: Uri,
    public pattern: string
  ) {}
}
export class Range {
  constructor(..._args: number[]) {}
}
export class Position {
  constructor(
    public line: number,
    public character: number
  ) {}
}
export class WorkspaceEdit {
  operations: Array<{ type: string; uri: Uri; text?: string }> = [];
  replace(uri: Uri, _range: Range, text: string) {
    this.operations.push({ type: 'replace', uri, text });
  }
  createFile(uri: Uri) {
    this.operations.push({ type: 'create', uri });
  }
  insert(uri: Uri, _position: Position, text: string) {
    this.operations.push({ type: 'insert', uri, text });
  }
}
export const files = new Map<string, string>();
export const directories = new Map<string, Array<[string, number]>>();
export const configuration: Record<string, unknown> = {};
export const ConfigurationTarget = { Global: 1, Workspace: 2 };
export const ViewColumn = { Active: -1 };
export const save = vi.fn(async () => true);
const disposable = () => ({ dispose: vi.fn() });
export const workspace = {
  workspaceFolders: [{ uri: Uri.parse('file:///workspace'), name: 'Workspace' }],
  getConfiguration: () => ({
    get: <T>(key: string) => configuration[key] as T,
    update: vi.fn(async (key: string, value: unknown) => {
      configuration[key] = value;
    }),
  }),
  findFiles: vi.fn(async (..._args: unknown[]) =>
    [...files.keys()]
      .filter(
        (id) =>
          workspace.workspaceFolders.some((folder) => id.startsWith(folder.uri.toString() + '/')) &&
          id.endsWith('.kanban')
      )
      .map((id) => Uri.parse(id))
  ),
  onDidChangeConfiguration: vi.fn(disposable),
  onDidChangeWorkspaceFolders: vi.fn(disposable),
  onDidChangeTextDocument: vi.fn(disposable),
  onDidOpenTextDocument: vi.fn(disposable),
  textDocuments: [] as Array<{ uri: Uri; getText: () => string }>,
  createFileSystemWatcher: vi.fn(() => ({
    onDidChange: vi.fn(disposable),
    onDidCreate: vi.fn(disposable),
    onDidDelete: vi.fn(disposable),
    ...disposable(),
  })),
  fs: {
    rename:vi.fn(async(from:Uri,to:Uri)=>{if(!files.has(from.toString()))throw new FileSystemError("FileNotFound");files.set(to.toString(),files.get(from.toString())!);files.delete(from.toString());}),
    readFile: vi.fn(async (uri: Uri) => {
      const text = files.get(uri.toString());
      if (text === undefined) throw new FileSystemError('FileNotFound');
      return new TextEncoder().encode(text);
    }),
    writeFile: vi.fn(async (uri: Uri, data: Uint8Array) => {
      files.set(uri.toString(), new TextDecoder().decode(data));
      const parent = Uri.joinPath(uri, '..').toString();
      const entries = directories.get(parent) ?? [];
      const name = uri.path.split('/').slice(-1)[0];
      if (!entries.some(([entry]) => entry === name)) directories.set(parent, [...entries, [name, FileType.File]]);
    }),
    createDirectory: vi.fn(async (uri: Uri) => {
      if (!directories.has(uri.toString())) directories.set(uri.toString(), []);
    }),
    readDirectory: vi.fn(async (uri: Uri) => {
      const entries = directories.get(uri.toString());
      if (!entries) throw new FileSystemError('FileNotFound');
      return entries;
    }),
    stat: vi.fn(async (uri: Uri) => {
      if (!files.has(uri.toString())) throw new FileSystemError('FileNotFound');
      return { type: FileType.File };
    }),
  },
  openTextDocument: vi.fn(async (uri: Uri) => {
    if (!files.has(uri.toString())) throw new FileSystemError('FileNotFound');
    return { uri, getText: () => files.get(uri.toString())!, lineCount: 1, save };
  }),
  applyEdit: vi.fn(async (edit: WorkspaceEdit) => {
    for (const operation of edit.operations) {
      const id = operation.uri.toString();
      if (operation.type === 'create' && files.has(id)) return false;
      files.set(id, operation.text ?? '');
      const parent = Uri.joinPath(operation.uri, '..').toString();
      const entries = directories.get(parent) ?? [];
      const name = operation.uri.path.split('/').slice(-1)[0];
      if (!entries.some(([entry]) => entry === name)) directories.set(parent, [...entries, [name, FileType.File]]);
    }
    return true;
  }),
};
export const window = {
  activeTextEditor: undefined as
    | undefined
    | { document: { getText: (selection: unknown) => string }; selection: unknown },
  showInputBox: vi.fn(async (..._args: unknown[]): Promise<string | undefined> => undefined),
  onDidChangeWindowState: vi.fn(disposable),
  createWebviewPanel: vi.fn(() => {
    let onDispose = () => {};
    return {
      webview: {
        html: '',
        cspSource: 'https://webview.test',
        asWebviewUri: (uri: Uri) => uri,
        postMessage: vi.fn(async (_message: unknown) => true),
        onDidReceiveMessage: vi.fn((_listener: (message: unknown) => unknown) => disposable()),
      },
      onDidDispose: vi.fn((listener: () => void) => {
        onDispose = listener;
        return disposable();
      }),
      reveal: vi.fn(),
      dispose: vi.fn(() => onDispose()),
    };
  }),
  showErrorMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showInformationMessage: vi.fn(async (..._args: unknown[]): Promise<string | undefined> => undefined),
  showSaveDialog: vi.fn(async (..._args: unknown[]): Promise<Uri | undefined> => undefined),
  showQuickPick: vi.fn(
    async (..._args: unknown[]): Promise<{ label: string; action: string } | undefined> => undefined
  ),
  showOpenDialog: vi.fn(async (..._args: unknown[]): Promise<Uri[] | undefined> => undefined),
};
export const commands = { executeCommand: vi.fn() };
export const env = { openExternal: vi.fn(), clipboard: { writeText: vi.fn(async (_text: string) => {}) } };
