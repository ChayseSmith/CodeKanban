import { registerCloud } from './cloud/bridge';
import { registerExtensionUpdates } from './extensionUpdates';
import { SavedBoardLog, configuredMasterBoard } from './actionLog';
import { createFolderBoard } from './createFolderBoard';
import { ReminderService } from './reminderService';
import { addEditorSelection } from './selectionWorkItems';
import { findTodoBookmarks } from './todoBookmarks';
import { WindowTitleController } from './windowTitle';
import { showTasksView } from './showTasksView';
import { Buffer } from 'node:buffer';
import * as vscode from 'vscode';
import { KanbanEditorProvider } from './kanbanEditor';
import { createDefaultBoard } from './createDefaultBoard';
import { toggleKanban } from './toggleKanban';
import { PanelBoardViewProvider } from './panelBoardView';
import { ShortcutBounceViewProvider } from './shortcutBounceView';

let windowTitle: WindowTitleController | undefined;

export function activate(context: vscode.ExtensionContext) {
  registerExtensionUpdates(context);
  const cloudService=registerCloud(context);
  context.subscriptions.push(vscode.commands.registerCommand('code-kanban.create-folder-board', createFolderBoard));
  context.subscriptions.push(vscode.commands.registerCommand('code-kanban.show-tasks', () => showTasksView(context)));
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.show-taskless-work-items', async () => {
      if (vscode.workspace.getConfiguration().get<string>('code-kanban.activity-bar-mode') !== 'panel')
        await vscode.workspace
          .getConfiguration()
          .update('code-kanban.activity-bar-mode', 'panel', vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('code-kanban.taskless-view.focus');
    })
  );
  const kanbanWatcher = vscode.workspace.createFileSystemWatcher('**/*.kanban');
  const reminders = new ReminderService(context, kanbanWatcher);
  context.subscriptions.push(reminders);
  if(cloudService)context.subscriptions.push(cloudService.onDidChange(()=>void reminders.refresh()));
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.preview-alarm', () => reminders.previewAlarm())
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.reminder-status', () => reminders.showStatus())
  );
  void reminders.refresh();
  windowTitle = new WindowTitleController(context, kanbanWatcher);
  context.subscriptions.push(windowTitle);
  void windowTitle.refresh();
  const panelBoardProvider = new PanelBoardViewProvider(context, kanbanWatcher);
  context.subscriptions.push(vscode.commands.registerCommand('code-kanban.select-cloud-workspace',(uri:vscode.Uri)=>panelBoardProvider.openCloudWorkspace(uri)));
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.global-reload', () => panelBoardProvider.globalReload()),
    vscode.commands.registerCommand('code-kanban.cache-board', (uri: vscode.Uri) => panelBoardProvider.cacheBoard(uri))
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.new-ado-user-story', () => panelBoardProvider.newAdoUserStory()),
    vscode.commands.registerCommand('code-kanban.collapse-board-columns', () =>
      panelBoardProvider.collapseAllColumns('board')
    ),
    vscode.commands.registerCommand('code-kanban.collapse-cross-board-columns', () =>
      panelBoardProvider.collapseAllColumns('cross-board')
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.open-workspace-board', (uri: vscode.Uri) =>
      panelBoardProvider.openWorkspaceBoardFile(uri)
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.add-work-item-bookmark', () => {
      const editor = vscode.window.activeTextEditor;
      if (editor) return panelBoardProvider.addWorkItemBookmark(editor.document.uri, editor.selection.active);
    }),
    vscode.commands.registerCommand('code-kanban.add-todos-as-bookmarks', () => {
      const editor = vscode.window.activeTextEditor;
      if (editor) return panelBoardProvider.addTodoBookmarks(editor.document.uri, findTodoBookmarks(editor.document.getText()));
    }),
    vscode.commands.registerCommand('code-kanban.add-selection-as-work-items', () =>
      addEditorSelection(false, () => panelBoardProvider.captureSelectionTarget())
    ),
    vscode.commands.registerCommand('code-kanban.add-selection-as-parented-work-items', () =>
      addEditorSelection('parented', () => panelBoardProvider.captureSelectionTarget(true))
    ),
    vscode.commands.registerCommand('code-kanban.add-selection-as-tasks', () =>
      addEditorSelection(true, () => panelBoardProvider.captureSelectionTarget())
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.configure-default-template', () =>
      vscode.commands.executeCommand('workbench.action.openSettings', 'code-kanban.default-template')
    )
  );

  context.subscriptions.push(
    KanbanEditorProvider.register(context),
    vscode.commands.registerCommand('code-kanban.new', async () => {
      const fileInfos = await vscode.window.showSaveDialog({
        saveLabel: 'Create kanban',
        filters: {
          Kanban: ['kanban'],
        },
      });
      if (!fileInfos?.path.endsWith('.kanban')) {
        return;
      }

      try {
        const initialKanban = await createDefaultBoard();
        const kanbanJson = Buffer.from(JSON.stringify(initialKanban, null, 2), 'utf8');
        const creationLog = new SavedBoardLog(configuredMasterBoard);
        creationLog.opened({ uri: fileInfos, getText: () => '' });
        await vscode.workspace.fs.writeFile(fileInfos, kanbanJson);
        void creationLog.saved({ uri: fileInfos, getText: () => kanbanJson.toString('utf8') });
        await panelBoardProvider.cacheBoard(fileInfos);
        await vscode.commands.executeCommand('vscode.openWith', fileInfos, 'code-kanban.edit');
      } catch (error) {
        await vscode.window.showErrorMessage(
          `Cannot create board: ${error instanceof Error ? error.message : String(error)}`
        );
        console.error('Cannot create file', error);
      }
    }),
    vscode.commands.registerCommand('code-kanban.toggle', () => toggleKanban(panelBoardProvider))
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.configure-master-board', () =>
      panelBoardProvider.configureMasterBoard()
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.show-cross-board-columns', async () => {
      await vscode.workspace
        .getConfiguration()
        .update('code-kanban.activity-bar-mode', 'panel', vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('code-kanban.cross-board-view.focus');
    })
  );
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      'code-kanban.cross-board-view',
      {
        resolveWebviewView: (view) => panelBoardProvider.resolveCrossBoardWebviewView(view),
      },
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      'code-kanban.audit-view',
      {
        resolveWebviewView: (view) => panelBoardProvider.resolveAuditWebviewView(view),
      },
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('code-kanban.show-audit-history', async () => {
      await vscode.workspace
        .getConfiguration()
        .update('code-kanban.activity-bar-mode', 'panel', vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('code-kanban.audit-view.focus');
    })
  );

  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.text = '$(checklist) Code Kanban';
  statusBarItem.tooltip = 'Toggle Code Kanban (Ctrl+Alt+K)';
  statusBarItem.command = 'code-kanban.toggle';
  const syncStatusBar = () => {
    const config = vscode.workspace.getConfiguration();
    const mode = config.get<'shortcut' | 'panel'>('code-kanban.activity-bar-mode') ?? 'shortcut';
    const shortcutLocation =
      config.get<'status-bar' | 'activity-bar'>('code-kanban.shortcut-mode.button-location') ?? 'status-bar';
    // Status bar shows whenever the button isn't anchored to the activity bar.
    // In panel mode the activity-bar icon is always present, but the status-bar button
    // is still useful as an alternative entry point.
    const hideStatusBar = mode === 'shortcut' && shortcutLocation === 'activity-bar';
    if (hideStatusBar) {
      statusBarItem.hide();
    } else {
      statusBarItem.show();
    }
  };
  syncStatusBar();
  context.subscriptions.push(
    statusBarItem,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (
        e.affectsConfiguration('code-kanban.activity-bar-mode') ||
        e.affectsConfiguration('code-kanban.shortcut-mode.button-location')
      ) {
        syncStatusBar();
      }
    })
  );

  const shortcutBounceProvider = new ShortcutBounceViewProvider();
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('code-kanban.shortcut-view', shortcutBounceProvider)
  );

  context.subscriptions.push(
    kanbanWatcher,
    vscode.window.registerWebviewViewProvider('code-kanban.panel-view', panelBoardProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.window.registerWebviewViewProvider(
      'code-kanban.taskless-view',
      {
        resolveWebviewView: (view) => panelBoardProvider.resolveTasklessWebviewView(view),
      },
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    vscode.window.registerWebviewViewProvider(
      'code-kanban.tasks-view',
      {
        resolveWebviewView: (view) => panelBoardProvider.resolveTasksWebviewView(view),
      },
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );
  void showTasksView(context, true).catch((error) => console.error('Code Kanban: could not reveal Tasks', error));
}

export async function deactivate(): Promise<void> {
  await windowTitle?.dispose();
}
