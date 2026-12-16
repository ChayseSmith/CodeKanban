import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';

const releases = 'https://github.com/ChayseSmith/CodeKanban/releases/download';
const feedUrl = releases + '/android-beta/vscode-chaysesmith-update.json';

function versionParts(version: string) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid extension version.');
  const parts = version.split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error('Invalid extension version.');
  return parts;
}

function isNewer(candidate: string, current: string) {
  const installed = versionParts(current);
  const difference = versionParts(candidate).map((part, index) => part - installed[index]).find(Boolean);
  return difference !== undefined && difference > 0;
}

async function download(url: string, timeout: number) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status + '.');
  return response;
}

async function applyUpdate(current: string, progress: vscode.Progress<{ message?: string }>) {
  const manifest = await (await download(feedUrl, 15_000)).json();
  const { version, tag, sha256 } = manifest ?? {};
  if (
    typeof version !== 'string' ||
    typeof tag !== 'string' || !/^android-\d+$/.test(tag) ||
    typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)
  ) {
    throw new Error('Invalid GitHub update metadata.');
  }
  if (!isNewer(version, current)) return;

  progress.report({ message: 'Downloading Code Kanban ' + version + '…' });
  const name = 'code-kanban-' + version + '.vsix';
  const response = await download(releases + '/' + tag + '/' + name, 120_000);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new Error('The downloaded VSIX failed its checksum check.');
  }

  const directory = await mkdtemp(join(tmpdir(), 'code-kanban-update-'));
  try {
    const path = join(directory, name);
    await writeFile(path, bytes);
    progress.report({ message: 'Installing Code Kanban ' + version + '…' });
    await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(path));
    return version;
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

export function registerExtensionUpdates(context: vscode.ExtensionContext) {
  const command = 'code-kanban.check-for-updates';
  const button = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  button.text = '$(cloud-download) Kanban Update';
  button.tooltip = 'Check GitHub for a Code Kanban update and install it';
  button.command = command;
  button.show();

  let updating = false;
  let installedVersion: string | undefined;
  context.subscriptions.push(button, vscode.commands.registerCommand(command, async () => {
    if (updating) return;
    updating = true;
    try {
      if (!installedVersion) {
        installedVersion = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: 'Checking for Code Kanban updates' },
          progress => applyUpdate(context.extension.packageJSON.version, progress)
        );
      }
      if (!installedVersion) {
        void vscode.window.showInformationMessage('Code Kanban is up to date.');
        return;
      }
      const action = await vscode.window.showInformationMessage(
        'Code Kanban ' + installedVersion + ' is installed. Reload VS Code to activate it.',
        'Reload Window'
      );
      if (action) await vscode.commands.executeCommand('workbench.action.reloadWindow');
    } catch (error) {
      void vscode.window.showErrorMessage('Code Kanban update failed: ' + (error instanceof Error ? error.message : String(error)));
    } finally {
      updating = false;
    }
  }));
}