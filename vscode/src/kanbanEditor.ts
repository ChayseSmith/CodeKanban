import { cloud,cloudMessage } from './cloud/bridge';
import { TaskUpdateBatch, parseTaskChange, saveTaskChanges } from './taskUpdateBatch';
import { runUserPreference } from './userPreference';
import { preferenceProgressKey } from './preferenceScopes';
import { openWorkItemBookmark } from './workItemBookmarks';
import { openNewAdoStory } from './newAdoStory';
import { masterActionLog, configuredMasterBoard } from './actionLog';
import { ensureDefaultLayout } from './defaultLayout';
import { moveWorkItem } from './moveWorkItem';
import * as vscode from 'vscode';
import { type Kanban, toJson } from './kanban/models/kanban';
import { buildWebviewHtml, readSidebarSettings } from './webviewHtml';

const viewType = 'code-kanban.edit';

export class KanbanEditorProvider implements vscode.CustomTextEditorProvider {
  public static register(context: vscode.ExtensionContext): vscode.Disposable {
    const provider = new KanbanEditorProvider(context);
    const providerRegistration = vscode.window.registerCustomEditorProvider(viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    });
    return providerRegistration;
  }

  constructor(private readonly context: vscode.ExtensionContext) {}

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken
  ): Promise<void> {
    webviewPanel.webview.options = {
      enableScripts: true,
    };

    let pending = Promise.resolve();
    let layoutChecked = false;
    const updateWebview = async () => {
      await webviewPanel.webview.postMessage({
        type: 'update',
        cloud:cloud?.info(document.uri),
        preferenceKeys: Object.keys(this.context.workspaceState.get<Record<string, unknown>>(preferenceProgressKey) ?? {}),
        preferenceBoardId: document.uri.toString(),
        checkDefaultLayout: !layoutChecked && (!cloud || cloud.canConfigure(document.uri)),
        reminderSnoozeMinutes: readSidebarSettings().reminderSnoozeMinutes,
        adoUrl: readSidebarSettings().adoUrl,
        title: document.uri.path.split('/')?.slice(-1)[0]?.replace('.kanban', ''),
        text: document.getText(),
      });
    };
    const taskBatch = new TaskUpdateBatch(async (changes) => {
      let failure: unknown;
      pending = pending.then(async () => {
        try {
          await saveTaskChanges(changes);
          await updateWebview();
          await webviewPanel.webview.postMessage({ type: 'task-updates-result', requestIds: changes.map((change) => change.requestId), success: true });
        } catch (error) {
          failure = error;
          void vscode.window.showErrorMessage(`Could not save task changes. They remain queued and will be retried: ${String(error)}`);
        }
      });
      await pending;
      if (failure) throw failure;
    });
    const cloudListener=cloud?.onDidChange(()=>void updateWebview());
    const documentListener = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() === document.uri.toString()) void updateWebview();
    });
    const configListener = vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('code-kanban.reminder-snooze-minutes') || event.affectsConfiguration('code-kanban.ado-url')) void updateWebview();
    });
    webviewPanel.onDidDispose(() => {
      void taskBatch.flush().catch(() => undefined);
      cloudListener?.dispose();
      documentListener.dispose();
      configListener.dispose();
    });

    const handleMessage = async (e: {
      type:
        | 'load'
        | 'edit'
        | 'info-message'
        | 'open'
        | 'reload'
        | 'new-ado-user-story'
        | 'copy-work-item-reference'
        | 'move-work-item'
        | 'board-rendered'
        | 'open-work-item-bookmark'
        | 'cloud-action' | 'cloud-migrate' | 'cloud-open-board'
        | 'user-preference'
        | 'clear-user-preference';
      action?: string;
      value?: string;
      cardId?: string;
      listId?: string;
      message?: string;
      url?: string;
      uri?: string;
      line?: number;
      character?: number;
      kanban?: Kanban;
    }) => {
      switch (e.type) {
        case 'cloud-action':case 'cloud-migrate':case 'cloud-open-board':{const next=await cloudMessage(e.type,e.action,document.uri,vscode.workspace.getWorkspaceFolder(document.uri)?.uri);if(next)await vscode.commands.executeCommand('vscode.openWith',next,'code-kanban.edit');await updateWebview();break;}

        case 'user-preference':
        case 'clear-user-preference':
          try {
            await runUserPreference(
              [{ boardId: document.uri.toString(), listIds: e.listId ? [e.listId] : undefined }],
              e.type === 'clear-user-preference',
              this.context.workspaceState
            );
            await updateWebview();
          } catch (error) {
            void vscode.window.showErrorMessage(`Could not update user preference: ${String(error)}`);
          }
          break;
        case 'new-ado-user-story':
          await openNewAdoStory(document.uri);
          break;
        case 'copy-work-item-reference': {
          if (typeof e.value === 'string') await vscode.env.clipboard.writeText(e.value);
          break;
        }
        case 'move-work-item': {
          if (typeof e.listId === 'string' && typeof e.cardId === 'string') {
            try {
              if (await moveWorkItem(document.uri, e.listId, e.cardId)) {
                await updateWebview();
                await webviewPanel.webview.postMessage({ type: 'work-item-moved' });
              }
            } catch (error) {
              void vscode.window.showErrorMessage(`Could not move work item: ${String(error)}`);
            } finally {
              await webviewPanel.webview.postMessage({ type: 'work-item-move-finished' });
            }
          }
          break;
        }
        case 'load': {
          await updateWebview();
          break;
        }
        case 'board-rendered': {
          if (layoutChecked) break;
          layoutChecked = true;
          try {
            if (await ensureDefaultLayout(document)) await updateWebview();
          } catch (error) {
            void vscode.window.showErrorMessage(`Could not check default board layout: ${String(error)}`);
          }
          break;
        }

        case 'edit': {
          if(cloud?.mapped(document.uri))throw new Error('This file is a migration backup. Open the cloud board to edit.');
          // updateTextDocument logs internally on failure. The webview will
          // resend the full state on the next interaction, so a transient
          // false here doesn't lose data and shouldn't toast the user.
          await this.updateTextDocument(document, e.kanban!);
          break;
        }

        case 'info-message': {
          void vscode.window.showInformationMessage(e.message!, {
            modal: false,
          });
          break;
        }

        case 'open-work-item-bookmark': {
          await openWorkItemBookmark(e.uri, e.line, e.character);
          break;
        }

        case 'open': {
          await vscode.env.openExternal(vscode.Uri.parse(e.url!));
          break;
        }

        case 'reload': {
          await updateWebview();
          break;
        }
      }
    };
    webviewPanel.webview.onDidReceiveMessage((message) => {
      if(cloud?.mapped(document.uri)&&['edit','queue-task-update','user-preference','clear-user-preference','move-work-item','board-rendered'].includes(message.type)){if(message.type!=='board-rendered')void vscode.window.showErrorMessage('This file is a migration backup. Open the cloud board to edit.');return Promise.resolve();}
      if (message.type === 'queue-task-update') {
        try { taskBatch.add(parseTaskChange(message, document.uri.toString())); }
        catch (error) {
          void vscode.window.showErrorMessage(`Could not queue task changes: ${String(error)}`);
          void webviewPanel.webview.postMessage({ type: 'task-updates-result', requestIds: [message.requestId], success: false });
        }
        return Promise.resolve();
      }
      return taskBatch.flush().then(() => {
      pending = pending
        .then(async () => {
          const started = Date.now();
          const details = {
            action: message.type,
            board: document.uri.toString(),
            column: message.listId,
            workItem: message.cardId,
            view: 'editor',
          };
          void masterActionLog.write(configuredMasterBoard(), [{ event: 'action-start', ...details }]);
          try {
            await handleMessage(message);
          } catch (error) {
            void masterActionLog.write(configuredMasterBoard(), [
              { event: 'action-error', ...details, error: String(error) },
            ]);
            throw error;
          }
          void masterActionLog.write(configuredMasterBoard(), [
            { event: 'action-finished', ...details, durationMs: Date.now() - started },
          ]);
        })
        .catch((error) => {
          console.error('Code Kanban message failed', error);
        });
      return pending;
      }).catch(() => undefined);
    });
    webviewPanel.webview.html = this.getHtmlForWebview(webviewPanel.webview);
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const sidebarSettings = readSidebarSettings();
    return buildWebviewHtml(webview, this.context.extensionUri, {
      mode: 'editor',
      extensionVersion: this.context.extension?.packageJSON.version,
      ...sidebarSettings,
      collapsedLists: {},
    });
  }

  private async updateTextDocument(document: vscode.TextDocument, kanban: Kanban): Promise<boolean> {
    const text = toJson(kanban);

    if (document.getText() === text) {
      return true;
    }

    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);

    try {
      const applied = await vscode.workspace.applyEdit(edit);
      if (applied) {
        // Auto-save: persist immediately so the user never sees the
        // "Do you want to save?" dialog when closing the editor.
        try {
          await document.save();
        } catch (saveError) {
          // A save can race with a follow-up applyEdit (rapid React updates).
          // The next save call will catch up; nothing to surface to the user.
          console.warn('Code Kanban: document.save deferred', saveError);
        }

        return true;
      }

      // applyEdit returned false. Most often this is a transient race during
      // rapid consecutive edits — the next message from the webview will
      // re-send the full kanban state. Log it but don't toast.
      console.warn('Code Kanban: applyEdit returned false (likely a race with a concurrent edit)');
      return false;
    } catch (error) {
      console.error('Code Kanban: updateTextDocument failed', error);
      return false;
    }
  }
}
