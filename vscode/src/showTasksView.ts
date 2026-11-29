import * as vscode from 'vscode';

const MIGRATION_KEY = 'code-kanban.native-tasks-view-revealed';

export async function showTasksView(context: vscode.ExtensionContext, firstRun = false): Promise<void> {
  if (
    firstRun &&
    (context.workspaceState.get<boolean>(MIGRATION_KEY) ||
      vscode.workspace.getConfiguration().get<string>('code-kanban.activity-bar-mode') !== 'panel')
  )
    return;
  if (!firstRun)
    await vscode.workspace
      .getConfiguration()
      .update('code-kanban.activity-bar-mode', 'panel', vscode.ConfigurationTarget.Global);
  await vscode.commands.executeCommand('code-kanban.tasks-view.focus');
  await context.workspaceState.update(MIGRATION_KEY, true);
}
