import { cloud } from './cloud/service';
import { realpath } from 'node:fs/promises';
import { AlarmPanel, type AlarmAction } from './alarmPanel';
import { Buffer } from 'node:buffer';
import * as path from 'node:path';
import { homedir } from 'node:os';
import * as vscode from 'vscode';
import { fromJson, type Kanban, type Reminder } from './kanban/models/kanban';
import { snoozed } from './kanban/reminders';
import { claimReminder } from './reminderDelivery';

type Due = { uri: vscode.Uri; cardId: string; reminder: Reminder; title: string };
type Claim = (occurrence: string) => Promise<(() => Promise<void>) | undefined>;
const TRACKED_BOARDS = 'code-kanban.reminders.tracked-boards';
const EXCLUDES = '**/{.git,node_modules,.terraform,.venv,venv,__pycache__}/**';

export class ReminderService implements vscode.Disposable {
  private pending: Promise<void> = Promise.resolve();
  private boards = new Map<string, vscode.Uri>();
  private attempted = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private listeners: vscode.Disposable[];
  private masterWatcher: vscode.FileSystemWatcher | undefined;
  private masterKey = '';
  private claim: Claim;
  private alarms: AlarmPanel;
  private boardKeys = new Map<string, string>();
  private lastDiscovery = 0;
  private tracked = new Map<string, vscode.Uri>();
  private trackedWatchers = new Map<string, vscode.FileSystemWatcher>();
  private pendingCount = 0;
  private nextDue: number | undefined;
  private unreadable: string[] = [];
  private lastError: string | undefined;
  private ringing = new Map<string, { due: Due; release: () => Promise<void> }>();

  constructor(
    private readonly context: vscode.ExtensionContext,
    watcher: vscode.FileSystemWatcher,
    claim?: Claim
  ) {
    this.alarms = new AlarmPanel(context.extensionUri);
    for (const value of context.globalState?.get<string[]>(TRACKED_BOARDS) ?? []) {
      try {
        const uri = vscode.Uri.parse(value);
        if (uri.path.endsWith('.kanban')) this.tracked.set(value, uri);
      } catch {}
    }
    this.claim = claim ?? ((occurrence) => claimReminder(context.globalStorageUri.fsPath, occurrence));
    const changed = () => this.schedule(false);
    const created = () => this.schedule(true);
    this.listeners = [
      watcher.onDidChange(changed),
      watcher.onDidCreate(created),
      watcher.onDidDelete(created),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.path.endsWith('.kanban')) {
          this.track(event.document.uri);
          changed();
        }
      }),
      vscode.workspace.onDidOpenTextDocument((document) => {
        if (document.uri.path.endsWith('.kanban')) {
          this.track(document.uri);
          created();
        }
      }),
      vscode.window.onDidChangeWindowState(() => created()),
      vscode.workspace.onDidChangeWorkspaceFolders(created),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('code-kanban.master-board')) created();
      }),
    ];
  }

  private rescan = false;
  private schedule(discover: boolean) {
    if (this.disposed) return;
    this.rescan ||= discover;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      const scan = this.rescan;
      this.rescan = false;
      void this.refresh(scan);
    }, 200);
  }

  refresh(discover = true): Promise<void> {
    this.pending = this.pending
      .then(() => (this.disposed ? undefined : this.scan(discover)))
      .catch((error) => {
        this.lastError = String(error);
        console.error('Code Kanban: reminder scheduler', error);
        if (!this.disposed)
          this.timer = setTimeout(() => {
            void this.refresh(true);
          }, 60000);
      });
    return this.pending;
  }

  private master(): vscode.Uri | undefined {
    const configured = vscode.workspace.getConfiguration().get<string>('code-kanban.master-board')?.trim();
    if (!configured) return undefined;
    try {
      if (/^[a-z][a-z\d+.-]*:\/\//i.test(configured)) return vscode.Uri.parse(configured);
      // Match sidebar path conventions, including ~/ and relative workspace paths.
      if (configured.startsWith('~/') || configured.startsWith('~\\'))
        return vscode.Uri.file(path.join(homedir(), configured.slice(2)));
      if (path.isAbsolute(configured)) return vscode.Uri.file(configured);
      const root = vscode.workspace.workspaceFolders?.[0]?.uri;
      return root ? vscode.Uri.joinPath(root, configured) : undefined;
    } catch {
      return undefined;
    }
  }

  private track(uri: vscode.Uri) {
    const key = uri.toString();
    this.boards.set(key, uri);
    if (this.tracked.has(key)) return;
    this.tracked.set(key, uri);
    void Promise.resolve(this.context.globalState?.update(TRACKED_BOARDS, [...this.tracked.keys()])).catch((error) =>
      console.error('Code Kanban: could not remember reminder board', error)
    );
    this.watchTracked(uri);
  }

  private watchTracked(uri: vscode.Uri) {
    const key = uri.toString();
    if (this.trackedWatchers.has(key)) return;
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), uri.path.split('/').at(-1)!)
    );
    watcher.onDidChange(() => this.schedule(false));
    watcher.onDidCreate(() => this.schedule(true));
    watcher.onDidDelete(() => this.schedule(true));
    this.trackedWatchers.set(key, watcher);
  }

  private async discover() {
    const boards = await vscode.workspace.findFiles('**/*.kanban', EXCLUDES);
    // Always include root boards and open documents, even when search omits them.
    for (const folder of vscode.workspace.workspaceFolders ?? [])
      boards.push(vscode.Uri.joinPath(folder.uri, '.todo.kanban'));
    for (const document of vscode.workspace.textDocuments ?? [])
      if (document.uri.path.endsWith('.kanban')) this.track(document.uri);
    for (const uri of this.tracked.values()) {
      boards.push(uri);
      this.watchTracked(uri);
    }
    const master = this.master();
    const key = master?.toString() ?? '';
    if (key !== this.masterKey) {
      this.masterWatcher?.dispose();
      this.masterKey = key;
      this.masterWatcher = master
        ? vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.joinPath(master, '..'), master.path.split('/').slice(-1)[0])
          )
        : undefined;
      this.masterWatcher?.onDidChange(() => this.schedule(false));
      this.masterWatcher?.onDidCreate(() => this.schedule(true));
      this.masterWatcher?.onDidDelete(() => this.schedule(true));
    }
    if (master) boards.push(master);
    this.boards = new Map(boards.filter(uri=>uri.scheme!=='kanban-cloud'&&!cloud?.mapped(uri)).map((uri) => [uri.toString(), uri]));
  }

  private occurrence(due: Due): string {
    const board =
      this.boardKeys.get(due.uri.toString()) ??
      (process.platform === 'win32' && due.uri.scheme === 'file'
        ? due.uri.toString().toLowerCase()
        : due.uri.toString());
    return JSON.stringify([board, due.cardId, due.reminder.id, due.reminder.at]);
  }

  private async scan(discover: boolean) {
    clearTimeout(this.timer);
    if (discover || Date.now() - this.lastDiscovery >= 60000) {
      await this.discover();
      this.lastDiscovery = Date.now();
    }
    this.lastError = undefined;
    this.pendingCount = 0;
    this.nextDue = undefined;
    this.unreadable = [];
    let next = Date.now() + 60000;
    const valid = new Set<string>();
    for (const uri of this.boards.values()) {
      if (this.disposed) return;
      let board: Kanban;
      try {
        const open = vscode.workspace.textDocuments?.find((document) => document.uri.toString() === uri.toString());
        const text = open?.getText() ?? Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
        board = await fromJson(text);
      } catch (error) {
        this.unreadable.push(uri.fsPath);
        // An incomplete save must not silence an already ringing alarm.
        for (const [key, active] of this.ringing)
          if ((error as { code?: string }).code !== 'FileNotFound' && active.due.uri.toString() === uri.toString())
            valid.add(key);
        continue;
      }
      if (uri.scheme === 'file') {
        const physical = await realpath(uri.fsPath).catch(() => uri.fsPath);
        const key = vscode.Uri.file(physical).toString();
        this.boardKeys.set(uri.toString(), process.platform === 'win32' ? key.toLowerCase() : key);
      }
      for (const card of board.lists.flatMap((list) => list.cards))
        for (const reminder of card.reminders ?? []) {
          const at = Date.parse(reminder.at);
          if (reminder.notifiedAt || !Number.isFinite(at)) continue;
          this.pendingCount++;
          this.nextDue = Math.min(this.nextDue ?? at, at);
          const due = { uri, cardId: card.id, reminder, title: card.title };
          const occurrence = this.occurrence(due);
          valid.add(occurrence);
          if (this.ringing.has(occurrence)) continue;
          if ((this.attempted.get(this.occurrence(due)) ?? 0) > Date.now()) continue;
          if (at <= Date.now()) await this.deliver(due);
          else next = Math.min(next, at);
        }
    }
    for (const [key, active] of this.ringing) {
      if (valid.has(key)) continue;
      this.ringing.delete(key);
      this.alarms.remove(key);
      await active.release();
    }
    if (!this.disposed)
      this.timer = setTimeout(
        () => {
          void this.refresh(false);
        },
        Math.max(1, next - Date.now())
      );
  }

  /** Patch only the matching reminder in the latest document; never revive removed/archived items. */
  private async patch(due: Due, change: (reminder: Reminder) => Reminder): Promise<boolean> {
    await vscode.workspace.fs.stat(due.uri);
    const document = await vscode.workspace.openTextDocument(due.uri);
    const before = document.getText();
    await fromJson(before);
    const board = JSON.parse(before) as Kanban;
    const cards = board.lists.flatMap((list) => list.cards).filter((card) => card.id === due.cardId);
    if (cards.length !== 1) return false;
    const card = cards[0];
    const reminder = card.reminders?.find(
      (reminder) => reminder.id === due.reminder.id && reminder.at === due.reminder.at
    );
    if (!reminder) return false;
    card.reminders = card.reminders!.map((item) => (item === reminder ? change(item) : item));
    if (document.getText() !== before) return false;
    const after = JSON.stringify(board, null, 2);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(due.uri, new vscode.Range(0, 0, document.lineCount, 0), after);
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error('Could not apply reminder changes.');
    try {
      if (!(await document.save())) throw new Error('Could not save reminder changes.');
    } catch (error) {
      // Do not leave an undelivered reminder marked as notified in the open document.
      if (document.getText() === after) {
        const rollback = new vscode.WorkspaceEdit();
        rollback.replace(due.uri, new vscode.Range(0, 0, document.lineCount, 0), before);
        await vscode.workspace.applyEdit(rollback);
      }
      throw error;
    }
    return true;
  }

  private async deliver(due: Due) {
    const occurrence = this.occurrence(due);
    this.attempted.set(occurrence, Date.now() + 60000);
    let release: (() => Promise<void>) | undefined;
    try {
      release = await this.claim(occurrence);
      if (!release) return;
      if (this.disposed) {
        await release();
        return;
      }
      // Another window may have acknowledged or snoozed after this window's scan.
      // Re-check the saved board after claiming, and also respect unsaved local removals.
      const matches = async (text: string) => {
        const latest = await fromJson(text);
        return latest.lists
          .flatMap((list) => list.cards)
          .some(
            (card) =>
              card.id === due.cardId &&
              card.reminders?.some(
                (reminder) => reminder.id === due.reminder.id && reminder.at === due.reminder.at && !reminder.notifiedAt
              )
          );
      };
      const disk = Buffer.from(await vscode.workspace.fs.readFile(due.uri)).toString('utf8');
      const open = vscode.workspace.textDocuments?.find((document) => document.uri.toString() === due.uri.toString());
      if (!(await matches(disk)) || (open && !(await matches(open.getText())))) {
        await release();
        return;
      }
      const config = vscode.workspace.getConfiguration();
      if ((config.get<string>('code-kanban.reminder-presentation') ?? 'alarm') === 'alarm') {
        this.ringing.set(occurrence, { due, release });
        const configured = config.get<number>('code-kanban.reminder-snooze-minutes') ?? 10;
        const minutes = Number.isFinite(configured) && configured > 0 ? configured : 10;
        const respond = (action: AlarmAction) => {
          const result = this.pending.then(async () => {
            if (this.disposed || !this.ringing.has(occurrence)) return false;
            // Acknowledgement is persisted only after an explicit response, not on display.
            await this.patch(due, (reminder) =>
              action === 'snooze' ? snoozed(reminder, minutes) : { ...reminder, notifiedAt: new Date().toISOString() }
            );
            this.ringing.delete(occurrence);
            this.alarms.remove(occurrence);
            this.attempted.delete(occurrence);
            // Keep the occurrence claimed after a successful response. This also
            // suppresses a second window whose open document is still stale.
            await this.scan(false);
            return true;
          });
          this.pending = result.then(
            () => undefined,
            () => undefined
          );
          return result;
        };
        try {
          this.alarms.show(
            {
              id: occurrence,
              title: due.title,
              board: due.uri.path.split('/').slice(-1)[0],
              at: due.reminder.at,
              minutes,
            },
            respond
          );
        } catch (error) {
          this.ringing.delete(occurrence);
          throw error;
        }
        if (config.get<boolean>('code-kanban.alarm-popup-dialog') === true) {
          void vscode.window
            .showInformationMessage(
              `Alarm: ${due.title}`,
              { modal: true, detail: 'The alarm sound repeats until you respond.' },
              `Snooze ${minutes} min`,
              'Dismiss'
            )
            .then((action) => {
              // Escape/Cancel leaves the alarm ringing in the alarm panel.
              if (action === 'Dismiss' || action === `Snooze ${minutes} min`)
                void respond(action === 'Dismiss' ? 'dismiss' : 'snooze').catch((error) => {
                  void vscode.window.showErrorMessage(
                    `Could not save alarm response: ${String(error)}. Use the alarm panel to retry.`
                  );
                });
            });
        }
        return;
      }
      if (!(await this.patch(due, (reminder) => ({ ...reminder, notifiedAt: new Date().toISOString() })))) {
        await release();
        this.attempted.delete(occurrence);
        return;
      }
      const configured = vscode.workspace.getConfiguration().get<number>('code-kanban.reminder-snooze-minutes') ?? 10;
      const minutes = Number.isFinite(configured) && configured > 0 ? configured : 10;
      const snooze = `Snooze ${minutes} min`;
      // Do not block scheduling other reminders while this notification remains open.
      void vscode.window
        .showInformationMessage(`Reminder: ${due.title} (${due.uri.path.split('/').slice(-1)[0]})`, snooze, 'Dismiss')
        .then((action) => {
          if (action !== snooze || this.disposed) return;
          this.pending = this.pending
            .then(async () => {
              if (await this.patch(due, (reminder) => snoozed(reminder, minutes))) await this.scan(false);
            })
            .catch((error) => console.error('Code Kanban: could not snooze reminder', error));
        });
    } catch (error) {
      if (release) await release();
      this.attempted.delete(occurrence);
      console.error('Code Kanban: could not deliver reminder', error);
    }
  }

  async showStatus() {
    await this.refresh(true);
    if (this.lastError) {
      await vscode.window.showErrorMessage(`Reminder monitoring needs attention: ${this.lastError}`, { modal: true });
      return;
    }
    const next =
      this.nextDue === undefined
        ? 'No pending reminders.'
        : `Next reminder: ${new Date(this.nextDue).toLocaleString()}.`;
    await vscode.window.showInformationMessage(
      `Reminders are running in the background. ${this.pendingCount} pending; ${this.ringing.size} ringing. ${next}`,
      {
        modal: true,
        detail: `Monitoring ${this.boards.size} boards, regardless of sidebar visibility or window focus.\n\n${[...this.boards.values()].map((uri) => uri.fsPath).join('\n')}${this.unreadable.length ? `\n\nCurrently unavailable or invalid:\n${this.unreadable.join('\n')}` : ''}\n\nVS Code must remain running. Overdue reminders are checked after startup or wake.`,
      }
    );
  }

  previewAlarm() {
    this.alarms.show(
      {
        id: 'preview',
        preview: true,
        title: 'Sound preview',
        board: 'Choose a sound and volume below. Dismiss to stop.',
        at: new Date().toISOString(),
        minutes: 10,
      },
      async () => true
    );
  }

  dispose() {
    this.disposed = true;
    const stopped = this.alarms.stopAudio();
    this.alarms.dispose();
    const active = [...this.ringing.values()];
    void stopped
      .then(() => Promise.all(active.map((item) => item.release())))
      .catch((error) => console.error('Code Kanban: alarm shutdown', error));
    this.ringing.clear();
    clearTimeout(this.timer);
    clearTimeout(this.refreshTimer);
    this.listeners.forEach((listener) => listener.dispose());
    this.masterWatcher?.dispose();
    for (const watcher of this.trackedWatchers.values()) watcher.dispose();
  }
}
