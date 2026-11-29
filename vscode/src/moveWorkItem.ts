import { homedir } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { fromJson, recordColumnMove, spawnRecurringIterations, type Kanban } from './kanban/models/kanban';

/** Preserve the raw documents, including extension data unknown to the current decoder. */
export async function transferWorkItem(source: vscode.Uri, destination: vscode.Uri, listId: string, cardId: string) {
  const key = (uri: vscode.Uri) =>
    process.platform === 'win32' && uri.scheme === 'file' ? uri.toString().toLowerCase() : uri.toString();
  if (key(source) === key(destination)) throw new Error('Choose a different board.');
  const sourceDoc = await vscode.workspace.openTextDocument(source);
  const destinationDoc = await vscode.workspace.openTextDocument(destination);
  const beforeSource = sourceDoc.getText(),
    beforeDestination = destinationDoc.getText();
  await fromJson(beforeSource);
  await fromJson(beforeDestination);
  const sourceBoard = JSON.parse(beforeSource) as Kanban;
  const destinationBoard = JSON.parse(beforeDestination) as Kanban;
  const list = sourceBoard.lists.find((item) => item.id === listId);
  const selected = list?.cards.filter((item) => item.id === cardId) ?? [];
  if (!list || selected.length !== 1)
    throw new Error('The work item was removed or changed. Refresh the board and try again.');
  const entries = [
    ...sourceBoard.lists.flatMap((column) => column.cards.map((card) => ({ card, column, archived: false }))),
    ...sourceBoard.archive.cards.map((card) => ({
      card,
      column: sourceBoard.lists.find((column) => column.id === card.listId) ??
        sourceBoard.archive.lists.find((column) => column.id === card.listId) ?? {
          id: card.listId,
          title: 'Archived column',
        },
      archived: true,
    })),
  ];
  const byId = new Map(entries.map((entry) => [entry.card.id, entry]));
  if (byId.size !== entries.length)
    throw new Error('The source board contains duplicate work item IDs. Fix them before moving items.');
  let movingRoot = byId.get(cardId)!;
  if (movingRoot.card.parentId) {
    const visited = new Set([cardId]);
    let root = movingRoot;
    while (root.card.parentId) {
      if (visited.has(root.card.parentId))
        throw new Error('The work item parent links contain a cycle. Fix them before moving items.');
      visited.add(root.card.parentId);
      const parent = byId.get(root.card.parentId);
      if (!parent)
        throw new Error('The parent work item could not be found. Fix the parent link before moving this item.');
      root = parent;
    }
    const choice = await vscode.window.showInformationMessage(
      `This work item has a parent. Move root parent "${root.card.title}" and all its descendants instead?`,
      {
        modal: true,
        detail:
          'Moving only this item also moves its descendants and removes its link to the parent left on this board.',
      },
      'Move root and all children',
      'Move this item and children'
    );
    if (!choice) return undefined;
    if (choice === 'Move root and all children') movingRoot = root;
    else if (choice !== 'Move this item and children') return undefined;
  }
  // Walk descendants iteratively so deeply nested families do not overflow the stack.
  const children = new Map<string, typeof entries>();
  for (const entry of entries) {
    if (!entry.card.parentId) continue;
    const siblings = children.get(entry.card.parentId) ?? [];
    siblings.push(entry);
    children.set(entry.card.parentId, siblings);
  }
  const family = [movingRoot];
  const movingIds = new Set([movingRoot.card.id]);
  for (let index = 0; index < family.length; index++) {
    for (const child of children.get(family[index].card.id) ?? []) {
      if (movingIds.has(child.card.id))
        throw new Error('The work item parent links contain a cycle. Fix them before moving items.');
      movingIds.add(child.card.id);
      family.push(child);
    }
  }
  if (!destinationBoard.lists.length)
    throw new Error('The destination board has no columns. Add a column before moving an item.');
  if (
    [...destinationBoard.lists.flatMap((item) => item.cards), ...destinationBoard.archive.cards].some((item) =>
      movingIds.has(item.id)
    )
  )
    throw new Error('The destination already contains a work item in this family. No changes were made.');
  const completedIds = new Set<string>();
  let targetTitle = '';
  for (const entry of family) {
    const target =
      destinationBoard.lists.find((column) => column.title === entry.column.title) ?? destinationBoard.lists[0];
    const moved = {
      ...recordColumnMove(entry.card, entry.column, target, {
        fromBoard: source.toString(),
        toBoard: destination.toString(),
      }),
      listId: target.id,
      parentId: movingIds.has(entry.card.parentId ?? '') ? entry.card.parentId : undefined,
    };
    if (entry === movingRoot) targetTitle = target.title;
    // Archived descendants remain archived, with their column mapped for later restoration.
    if (entry.archived) destinationBoard.archive.cards.push(moved);
    else {
      target.cards.push(moved);
      if (
        entry.column.id !== sourceBoard.lists[sourceBoard.lists.length - 1]?.id &&
        target.id === destinationBoard.lists[destinationBoard.lists.length - 1]?.id
      )
        completedIds.add(moved.id);
    }
    for (const label of moved.labels) {
      if (!destinationBoard.settings.labels.some((item) => item.id === label.id))
        destinationBoard.settings.labels.push(label);
    }
  }
  destinationBoard.lists = spawnRecurringIterations(
    destinationBoard.lists,
    completedIds,
    destinationBoard.archive.cards
  );
  for (const column of sourceBoard.lists) column.cards = column.cards.filter((card) => !movingIds.has(card.id));
  sourceBoard.archive.cards = sourceBoard.archive.cards.filter((card) => !movingIds.has(card.id));
  const afterSource = JSON.stringify(sourceBoard, null, 2),
    afterDestination = JSON.stringify(destinationBoard, null, 2);
  if (sourceDoc.getText() !== beforeSource || destinationDoc.getText() !== beforeDestination)
    throw new Error('A board changed during the move. Try again.');
  const edit = new vscode.WorkspaceEdit();
  edit.replace(source, new vscode.Range(0, 0, sourceDoc.lineCount, 0), afterSource);
  edit.replace(destination, new vscode.Range(0, 0, destinationDoc.lineCount, 0), afterDestination);
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The move could not be applied.');
  try {
    // Save the destination first: a failure must never remove the only durable copy.
    if (!(await destinationDoc.save())) throw new Error('Could not save the destination board.');
    if (!(await sourceDoc.save())) throw new Error('Could not save the source board.');
  } catch (error) {
    if (sourceDoc.getText() !== afterSource || destinationDoc.getText() !== afterDestination)
      throw new Error(`Move interrupted by another edit. Check both boards before retrying. ${String(error)}`);
    const restore = new vscode.WorkspaceEdit();
    restore.replace(source, new vscode.Range(0, 0, sourceDoc.lineCount, 0), beforeSource);
    if (!(await vscode.workspace.applyEdit(restore)) || !(await sourceDoc.save()))
      throw new Error(
        'Could not restore the source after a save failure. The destination retains the work item; check both boards.'
      );
    if (destinationDoc.getText() !== afterDestination)
      throw new Error('The source was restored, but the destination changed during recovery. Check both boards.');
    const undoDestination = new vscode.WorkspaceEdit();
    undoDestination.replace(destination, new vscode.Range(0, 0, destinationDoc.lineCount, 0), beforeDestination);
    if (!(await vscode.workspace.applyEdit(undoDestination)) || !(await destinationDoc.save()))
      throw new Error('The source was restored, but the destination may also contain the item. Check both boards.');
    throw error;
  }
  return targetTitle;
}

let pending: Promise<unknown> = Promise.resolve();
export function moveWorkItem(source: vscode.Uri, listId: string, cardId: string): Promise<boolean> {
  const result = pending.then(async () => {
    const boards = await vscode.workspace.findFiles(
      '**/*.kanban',
      '**/{.git,node_modules,.terraform,.venv,venv,__pycache__}/**'
    );
    const master = vscode.workspace.getConfiguration().get<string>('code-kanban.master-board')?.trim();
    if (master) {
      const uri = /^[a-z][a-z\d+.-]*:\/\//i.test(master)
        ? vscode.Uri.parse(master)
        : master.startsWith('~/') || master.startsWith('~\\')
          ? vscode.Uri.file(path.join(homedir(), master.slice(2)))
          : path.isAbsolute(master)
            ? vscode.Uri.file(master)
            : vscode.workspace.workspaceFolders?.[0]
              ? vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, master)
              : undefined;
      if (uri && !boards.some((board) => board.toString() === uri.toString())) boards.push(uri);
    }
    const choices = boards
      .filter((uri) => uri.toString() !== source.toString())
      .map((uri) => ({
        label: uri.path.split('/').at(-1)!,
        description: uri.fsPath,
        uri,
      }));
    const browse = { label: 'Browse for another board...', description: '', uri: undefined as vscode.Uri | undefined };
    const selected = await vscode.window.showQuickPick([...choices, browse], {
      placeHolder: 'Move work item to which board?',
      matchOnDescription: true,
    });
    if (!selected) return false;
    const destination =
      selected.uri ??
      (
        await vscode.window.showOpenDialog({
          canSelectMany: false,
          filters: { 'Kanban boards': ['kanban'] },
          openLabel: 'Move to this board',
        })
      )?.[0];
    if (!destination) return false;
    return (await transferWorkItem(source, destination, listId, cardId)) !== undefined;
  });
  pending = result.catch(() => undefined);
  return result;
}
