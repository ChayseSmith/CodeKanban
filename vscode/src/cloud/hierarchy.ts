import { randomUUID } from 'node:crypto';
export type FileBoard = { id: string; relativePath: string; exists: boolean };
export type PlannedBoard = FileBoard & { cloudId: string; parent: string; name: string };
export const folder = (relative: string) => relative.split('/').slice(0, -1).join('/');
export function planHierarchy(
  entries: FileBoard[],
  existing: Record<string, string> = {},
  workspaceName = 'Workspace'
): PlannedBoard[] {
  const files = entries
    .filter((entry) => entry.exists)
    .map((entry) => ({ ...entry, relativePath: entry.relativePath.replaceAll('\\', '/') }));
  const root = files.find((entry) => entry.relativePath === '.todo.kanban');
  if (!root)
    files.push({
      id: entries.find((entry) => entry.relativePath === '.todo.kanban')?.id ?? 'workspace-root',
      relativePath: '.todo.kanban',
      exists: false,
    });
  const hubs = new Map<string, FileBoard>();
  for (const entry of [...files].sort((a, b) => a.relativePath.localeCompare(b.relativePath))) {
    const directory = folder(entry.relativePath),
      old = hubs.get(directory);
    if (!old || entry.relativePath.endsWith('/.todo.kanban') || entry.relativePath === '.todo.kanban')
      hubs.set(directory, entry);
  }
  const ids = new Map(files.map((entry) => [entry.id, existing[entry.id] ?? randomUUID()]));
  return files
    .map((entry) => {
      const directory = folder(entry.relativePath);
      let parent: FileBoard | undefined;
      if (hubs.get(directory)?.id !== entry.id) parent = hubs.get(directory);
      else if (directory) {
        let ancestor = directory.split('/').slice(0, -1).join('/');
        while (true) {
          parent = hubs.get(ancestor);
          if (parent || !ancestor) break;
          ancestor = ancestor.split('/').slice(0, -1).join('/');
        }
      }
      const filename = entry.relativePath.split('/').at(-1)!;
      const name =
        filename !== '.todo.kanban'
          ? filename.replace(/\.kanban$/, '')
          : !directory
            ? workspaceName
            : directory
                .slice(parent ? folder(parent.relativePath).length + (folder(parent.relativePath) ? 1 : 0) : 0)
                .replaceAll('/', ' / ');
      return { ...entry, cloudId: ids.get(entry.id)!, parent: parent ? ids.get(parent.id)! : '', name };
    })
    .sort(
      (a, b) =>
        a.relativePath.split('/').length - b.relativePath.split('/').length ||
        Number(a.relativePath.split('/').at(-1) !== '.todo.kanban') -
          Number(b.relativePath.split('/').at(-1) !== '.todo.kanban') ||
        a.relativePath.localeCompare(b.relativePath)
    );
}
export function migrationScope(plan: PlannedBoard[], selected: string): PlannedBoard[] {
  const target = plan.find((entry) => entry.id === selected);
  if (!target) throw new Error('The board is outside the selected workspace.');
  const included = new Set([target.cloudId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of plan)
      if (entry.parent && included.has(entry.parent) && !included.has(entry.cloudId)) {
        included.add(entry.cloudId);
        changed = true;
      }
  }
  changed = true;
  while (changed) {
    changed = false;
    for (const entry of plan)
      if (included.has(entry.cloudId) && entry.parent && !included.has(entry.parent)) {
        included.add(entry.parent);
        changed = true;
      }
  }
  return plan.filter((entry) => included.has(entry.cloudId));
}
