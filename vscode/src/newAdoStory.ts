import * as vscode from 'vscode';

export const newAdoStorySetting = 'code-kanban.new-ado-user-story-url';
export async function openNewAdoStory(resource?: vscode.Uri): Promise<void> {
  const value = vscode.workspace.getConfiguration(undefined, resource).get<string>(newAdoStorySetting)?.trim();
  if (!value) {
    const choice = await vscode.window.showInformationMessage(
      'Configure the New ADO User Story URL first.',
      'Open Settings'
    );
    if (choice === 'Open Settings')
      await vscode.commands.executeCommand('workbench.action.openSettings', newAdoStorySetting);
    return;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Unsupported URL scheme');
  } catch {
    await vscode.window.showErrorMessage('New ADO User Story URL must be a valid HTTP or HTTPS URL.');
    return;
  }
  if ((await vscode.env.openExternal(vscode.Uri.parse(value))) === false)
    await vscode.window.showErrorMessage('The New ADO User Story URL could not be opened.');
}
