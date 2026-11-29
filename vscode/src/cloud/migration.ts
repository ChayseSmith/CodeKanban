import * as vscode from 'vscode';
import { randomUUID, createHash } from 'node:crypto';
import { fromJson } from '../kanban/models/kanban';
import { createDefaultBoard } from '../createDefaultBoard';
import { planHierarchy, migrationScope, type FileBoard } from './hierarchy';
import { fromExtension, type Json } from './model';
import type { CloudService } from './service';
export type Bindings = Record<string, string>;
const BINDINGS = 'code-kanban.cloud-workspaces';
const filesKey = 'code-kanban.cloud-files';
export function boundWorkspace(service: CloudService, folder: vscode.Uri) {
  return service.context.workspaceState.get<Record<string, Bindings>>(BINDINGS)?.[service.uid()]?.[folder.toString()];
}
export async function attachWorkspace(service: CloudService, folder: vscode.Uri) {
  if (!service.uid()) throw new Error('Sign in first.');
  const groups = new Map<string, string>();
  for (const board of service.boards().values())
    if (board.vscodeWorkspaceId) groups.set(board.vscodeWorkspaceId, board.vscodeWorkspaceName ?? 'Cloud workspace');
  const picked = await vscode.window.showQuickPick([...groups].map(([id, label]) => ({ label, description: id, id })));
  if (!picked) return;
  const bindings = service.context.workspaceState.get<Record<string, Bindings>>(BINDINGS) ?? {};
  const mappings =
    service.context.globalState.get<Record<string, { uid: string; id: string; relativePath: string }>>(filesKey) ?? {};
  // Bind original paths as well as the workspace group, including a missing root file.
  // This makes opening the workspace on a second machine select its cloud root.
  for (const [key, board] of service.boards()) {
    const relative = board.vscodeRelativePath;
    if (
      board.vscodeWorkspaceId !== picked.id ||
      typeof relative !== 'string' ||
      relative.startsWith('/') ||
      relative.includes('\\') ||
      relative.split('/').some((part) => part === '..' || part === '.')
    )
      continue;
    mappings[vscode.Uri.joinPath(folder, ...relative.split('/')).toString()] = {
      uid: service.uid(),
      id: key.startsWith('shared:') ? key.slice(7) : key,
      relativePath: relative,
    };
  }
  await service.context.globalState.update(filesKey, mappings);
  bindings[service.uid()] = { ...bindings[service.uid()], [folder.toString()]: picked.id };
  await service.context.workspaceState.update(BINDINGS, bindings);
}
export function workspaceEntries(service: CloudService, folder: vscode.Uri, local: FileBoard[]): FileBoard[] {
  const workspace = boundWorkspace(service, folder),
    all = service.boards();
  const entries = local.map((entry) => ({
    ...entry,
    id: service.mappedUri(vscode.Uri.parse(entry.id)).toString(),
    exists: entry.exists || !!service.mapped(vscode.Uri.parse(entry.id)),
  }));
  const paths = new Map<string, string>();
  const visiting = new Set<string>();
  const relative = (key: string): string => {
    if (paths.has(key)) return paths.get(key)!;
    if (visiting.has(key)) throw new Error('Cloud board hierarchy contains a cycle.');
    visiting.add(key);
    const board = all.get(key)!;
    let result = board.vscodeRelativePath as string | undefined;
    if (result && folder.scheme === 'kanban-cloud')
      result =
        String(board.vscodeWorkspaceName ?? 'Workspace').replace(/[\/\\]/g, ' · ') +
        ' [' +
        String(board.vscodeWorkspaceId ?? board.id).slice(0, 6) +
        ']/' +
        result;
    if (!result) {
      const parent = service.parentKey(key, board);
      const base = parent && all.has(parent) ? relative(parent).split('/').slice(0, -1).join('/') : '';
      result = [base, String(board.name ?? 'Board').replace(/[\/\\]/g, ' · '), '.todo.kanban']
        .filter(Boolean)
        .join('/');
    }
    visiting.delete(key);
    paths.set(key, result);
    return result;
  };
  const belongs = (key: string): boolean => {
    const seen = new Set<string>();
    let current = key;
    while (current && !seen.has(current)) {
      seen.add(current);
      const board = all.get(current);
      if (!board) return false;
      if (board.vscodeWorkspaceId === workspace) return !!workspace;
      current = service.parentKey(current, board);
    }
    return false;
  };
  for (const [key] of all) {
    if (folder.scheme !== 'kanban-cloud' && !belongs(key)) continue;
    const id = service.uri(key).toString(),
      relativePath = relative(key);
    const index = entries.findIndex(
      (entry) => entry.id === id || (entry.relativePath === relativePath && service.mapped(vscode.Uri.parse(entry.id)))
    );
    if (index >= 0) entries[index] = { id, relativePath, exists: true };
    else entries.push({ id, relativePath, exists: true });
  }
  if (folder.scheme === 'kanban-cloud')
    return [
      { id: vscode.Uri.joinPath(folder, '.todo.kanban').toString(), relativePath: '.todo.kanban', exists: true },
      ...entries.filter((entry) => entry.relativePath !== '.todo.kanban'),
    ];
  return entries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}
export async function discoverFiles(folder: vscode.Uri): Promise<FileBoard[]> {
  const files: FileBoard[] = [];
  const pending = [{ uri: folder, relative: '' }];
  const excluded = new Set(['.git', 'node_modules', 'dist', '.venv', 'venv', '__pycache__', '.codex-check']);
  while (pending.length) {
    const current = pending.pop()!;
    for (const [name, type] of await vscode.workspace.fs.readDirectory(current.uri)) {
      if (type & vscode.FileType.SymbolicLink) continue;
      const relativePath = [current.relative, name].filter(Boolean).join('/'),
        uri = vscode.Uri.joinPath(current.uri, name);
      if (type & vscode.FileType.Directory) {
        if (!excluded.has(name)) pending.push({ uri, relative: relativePath });
      } else if (type & vscode.FileType.File && name.endsWith('.kanban'))
        files.push({ id: uri.toString(), relativePath, exists: true });
    }
  }
  if (!files.some((file) => file.relativePath === '.todo.kanban'))
    files.push({
      id: vscode.Uri.joinPath(folder, '.todo.kanban').toString(),
      relativePath: '.todo.kanban',
      exists: false,
    });
  return files;
}
export async function migrate(service: CloudService, uri: vscode.Uri) {
  if (uri.scheme !== 'file') throw new Error('Only file-based boards can be migrated.');
  await service.ready();
  if (!service.uid()) await service.signIn();
  await service.sync();
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri),
    folder = workspaceFolder?.uri ?? vscode.Uri.joinPath(uri, '..'),
    name = workspaceFolder?.name ?? folder.path.split('/').at(-1) ?? 'Workspace';
  const existing =
    service.context.globalState.get<Record<string, { uid: string; id: string; relativePath: string }>>(filesKey) ?? {};
  const original = await discoverFiles(folder);
  const known: Record<string, string> = {};
  for (const entry of original) if (existing[entry.id]?.uid === service.uid()) known[entry.id] = existing[entry.id].id;
  const journals = service.context.globalState.get<Record<string, Json>>('code-kanban.cloud-migrations') ?? {},
    journalKey = service.uid() + ':' + folder.toString();
  const journal = journals[journalKey] ?? {
    id: randomUUID(),
    workspaceId: boundWorkspace(service, folder) ?? randomUUID(),
    ids: {},
    startedAt: Date.now(),
  };
  journal.startedAt ??= Date.now();
  Object.assign(known, journal.ids);
  const plan = planHierarchy(original, known, name),
    scope = migrationScope(plan, uri.toString());
  for (const entry of plan) journal.ids[entry.id] = entry.cloudId;
  journals[journalKey] = journal;
  await service.context.globalState.update('code-kanban.cloud-migrations', journals);
  const pending = scope.filter((entry) => existing[entry.id]?.uid !== service.uid());
  const choice = await vscode.window.showWarningMessage(
    `Migrate ${pending.length} board(s) to cloud, including required ancestor boards and nested descendants? Relative workspace paths and breadcrumbs are preserved. Original files remain backups. Cloud reminder alerts are not enabled in VS Code yet; Android subscriptions stay device-specific.`,
    { modal: true },
    'Migrate to cloud'
  );
  if (!choice) return;
  const snapshots = new Map<string, string>();
  for (const entry of pending) {
    const source = vscode.Uri.parse(entry.id);
    const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === entry.id);
    if (open?.isDirty) throw new Error('Save or close unsaved board edits before migrating: ' + entry.relativePath);
    const text = entry.exists
      ? Buffer.from(await vscode.workspace.fs.readFile(source)).toString('utf8')
      : (journal.synthetic ?? JSON.stringify(await createDefaultBoard()));
    if (!entry.exists) {
      journal.synthetic = text;
      await service.context.globalState.update('code-kanban.cloud-migrations', journals);
    }
    await fromJson(text);
    snapshots.set(entry.id, text);
  }
  for (const entry of pending) {
    const parent = service.boards().has('shared:' + entry.parent) ? 'shared:' + entry.parent : entry.parent;
    const text = snapshots.get(entry.id)!;
    const native = fromExtension(
      JSON.parse(text),
      {
        id: entry.cloudId,
        name: entry.name,
        parent,
        columns: [],
        vscodeWorkspaceId: journal.workspaceId,
        vscodeWorkspaceName: name,
        vscodeRelativePath: entry.relativePath,
      },
      'vscode-' + service.context.globalState.get<string>('code-kanban.device-id', service.uid()),
      journal.startedAt
    );
    native.vscodeSourceHash = createHash('sha256').update(text).digest('hex');
    await service.uploadNativeBoard(native, journal.id);
  }
  for (const entry of pending) {
    const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === entry.id);
    if (open?.isDirty)
      throw new Error(
        'A board changed during migration; cloud copies were retained but local bindings were not activated. Save it and retry.'
      );
    if (
      entry.exists &&
      Buffer.from(await vscode.workspace.fs.readFile(vscode.Uri.parse(entry.id))).toString('utf8') !==
        snapshots.get(entry.id)
    )
      throw new Error(
        'A board changed during migration. Its cloud copy was retained without replacing the current local file.'
      );
  }
  for (const entry of scope)
    existing[entry.id] = { uid: service.uid(), id: entry.cloudId, relativePath: entry.relativePath };
  await service.context.globalState.update(filesKey, existing);
  const bindings = service.context.workspaceState.get<Record<string, Bindings>>(BINDINGS) ?? {};
  bindings[service.uid()] = { ...bindings[service.uid()], [folder.toString()]: journal.workspaceId };
  await service.context.workspaceState.update(BINDINGS, bindings);
  await service.sync();
  void vscode.window.showInformationMessage(
    'Boards migrated. Original files are backups; edits now use cloud storage.'
  );
  return service.mappedUri(uri);
}
