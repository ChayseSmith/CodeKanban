import * as vscode from 'vscode';
import { cloud, installCloud } from './service';
import { CloudFileSystem } from './filesystem';
import { attachWorkspace, migrate } from './migration';
export { cloud } from './service';
export function openCloudBoards() {
  if (!cloud?.uid()) throw new Error('Sign in before opening cloud boards.');
  const uri = vscode.Uri.from({ scheme: 'kanban-cloud', authority: cloud.uid(), path: '/' });
  if (!vscode.workspace.workspaceFolders?.some((folder) => folder.uri.toString() === uri.toString()))
    vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, {
      uri,
      name: 'Cloud boards',
    });
  void vscode.commands.executeCommand('code-kanban.select-cloud-workspace', uri);
  void vscode.commands.executeCommand('code-kanban.panel-view.focus');
}
export async function cloudMessage(type: string, action: string | undefined, board?: vscode.Uri, folder?: vscode.Uri) {
  if (!cloud) throw new Error('Cloud service is unavailable. Reload this extension.');
  if (type === 'cloud-migrate') {
    if (!board) throw new Error('Open a local board first.');
    return vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Migrating Kanban boards to cloud' },
      () => migrate(cloud!, board)
    );
  }
  if (type === 'cloud-open-board') {
    if (board) await vscode.commands.executeCommand('vscode.openWith', cloud.mappedUri(board), 'code-kanban.edit');
    return;
  }
  if (action === 'sync') await cloud.sync();
  else if (action === 'invitations') await cloud.invitations();
  else if (action === 'open') openCloudBoards();
  else {
    const picked = await cloud.accountMenu();
    if (picked === 'Open cloud boards') openCloudBoards();
    else if (picked === 'Attach workspace boards') {
      const choices = (vscode.workspace.workspaceFolders ?? []).filter((folder) => folder.uri.scheme === 'file');
      const target =
        folder?.scheme === 'file'
          ? folder
          : choices.length === 1
            ? choices[0].uri
            : (await vscode.window.showQuickPick(choices.map((folder) => ({ label: folder.name, uri: folder.uri }))))
                ?.uri;
      if (!target) throw new Error('Open a local workspace folder first.');
      await attachWorkspace(cloud, target);
    } else if (picked === 'Share current board') {
      if (!board || board.scheme !== 'kanban-cloud') throw new Error('Migrate/open a cloud board first.');
      await cloud.share(cloud.key(board));
    }
  }
}
export function registerCloud(context: vscode.ExtensionContext) {
  if (!context.secrets || !vscode.workspace.registerFileSystemProvider) return;
  const service = installCloud(context);
  const filesystem = new CloudFileSystem(service);
  context.subscriptions.push(
    filesystem,
    vscode.workspace.registerFileSystemProvider('kanban-cloud', filesystem, { isCaseSensitive: true })
  );
  const run = (action: () => unknown) =>
    Promise.resolve()
      .then(action)
      .catch((error) => vscode.window.showErrorMessage(String(error instanceof Error ? error.message : error)));
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.cloud-account', () =>
      run(() => cloudMessage('cloud-action', 'account', vscode.window.activeTextEditor?.document.uri))
    ),
    vscode.commands.registerCommand('code-kanban.cloud-open', () => run(openCloudBoards)),
    vscode.commands.registerCommand('code-kanban.cloud-migrate', (uri?: vscode.Uri) =>
      run(() => cloudMessage('cloud-migrate', undefined, uri ?? vscode.window.activeTextEditor?.document.uri))
    )
  );
  return service;
}
