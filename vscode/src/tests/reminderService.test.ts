import { realpath } from 'node:fs/promises';
import { AlarmPanel } from '../alarmPanel';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReminderService } from '../reminderService';
import { buildInitialKanban } from '../buildInitialKanban';
import { copyCard, fromJson } from '../kanban/models/kanban';
import * as mock from './vscodeMock';
const id = 'file:///workspace/.todo.kanban';
const now = Date.parse('2026-10-30T12:00:00Z');
const boardWith = (offset = 30000) => {
  const board = buildInitialKanban(['Active']);
  board.lists[0].cards = [
    {
      id: 'card',
      listId: board.lists[0].id,
      title: 'Work item',
      description: 'Keep this',
      dueDate: undefined,
      labels: [],
      checkboxes: [],
      comments: [],
      reminders: [{ id: 'reminder', kind: 'duration', at: new Date(now + offset).toISOString() }],
    },
  ];
  return board;
};

describe('persistent reminders', () => {
  let service: ReminderService;
  const persisted = new Map<string, unknown>();
  let claim: ReturnType<typeof vi.fn>;
  const saved = () => JSON.parse(mock.files.get(id)!);
  const reminder = () => saved().lists[0].cards[0].reminders[0];
  const create = () =>
    new ReminderService(
      {
        globalStorageUri: mock.Uri.file('/storage'),
        extensionUri: mock.Uri.file('/extension'),
        globalState: {
          get: (key: string) => persisted.get(key),
          update: async (key: string, value: unknown) => {
            persisted.set(key, value);
          },
        },
      } as never,
      mock.workspace.createFileSystemWatcher() as never,
      claim
    );
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.clearAllMocks();
    vi.mocked(realpath).mockImplementation(async (value) => String(value));
    mock.files.clear();
    mock.workspace.textDocuments = [];
    persisted.clear();
    for (const key of Object.keys(mock.configuration)) delete mock.configuration[key];
    mock.workspace.workspaceFolders = [{ uri: mock.Uri.parse('file:///workspace'), name: 'Workspace' }];
    mock.files.set(id, JSON.stringify({ ...boardWith(), unknown: 'preserved' }));
    mock.save.mockResolvedValue(true);
    mock.window.showInformationMessage.mockResolvedValue(undefined);
    claim = vi.fn(async () => vi.fn(async () => {}));
    mock.configuration['code-kanban.reminder-presentation'] = 'notification';
    service = create();
  });
  afterEach(() => {
    service.dispose();
    vi.useRealTimers();
  });
  const alarmPanel = () => mock.window.createWebviewPanel.mock.results.at(-1)!.value;
  const respondToAlarm = async (action: string) => {
    const panel = alarmPanel();
    const message = panel.webview.postMessage.mock.calls
      .filter(([message]) => (message as { type: string }).type === 'alarms')
      .at(-1)![0] as { alarms: Array<{ id: string }> };
    await panel.webview.onDidReceiveMessage.mock.calls[0][0]({ action, id: message.alarms[0].id });
  };
  it('rings without creating or showing any sidebar view, even if search omits the root board', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.workspace.findFiles.mockResolvedValueOnce([]);
    await service.refresh();
    expect(mock.window.createWebviewPanel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30000);
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(reminder().notifiedAt).toBeUndefined();
  });
  it('continues scheduling when the window loses focus', async () => {
    await service.refresh();
    const changed = mock.window.onDidChangeWindowState.mock.calls.at(-1)![0] as unknown as (event: {
      focused: boolean;
    }) => void;
    changed({ focused: false });
    await vi.advanceTimersByTimeAsync(30000);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('Work item'),
      'Snooze 10 min',
      'Dismiss'
    );
  });
  it('catches up immediately after waking or returning to the window', async () => {
    await service.refresh();
    vi.setSystemTime(now + 120000);
    const changed = mock.window.onDidChangeWindowState.mock.calls.at(-1)![0] as unknown as (event: {
      focused: boolean;
    }) => void;
    changed({ focused: true });
    await vi.advanceTimersByTimeAsync(200);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
  it('periodically discovers boards even when their create event was missed', async () => {
    mock.files.set(id, 'invalid');
    await service.refresh();
    mock.files.set('file:///workspace/new.kanban', JSON.stringify(boardWith(-1)));
    await vi.advanceTimersByTimeAsync(60000);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
  it('tracks external boards when opened and restores monitoring after reload', async () => {
    mock.files.set(id, 'invalid');
    const external = mock.Uri.parse('file:///outside/tasks.kanban');
    mock.files.set(external.toString(), JSON.stringify(boardWith(30000)));
    await service.refresh();
    const opened = mock.workspace.onDidOpenTextDocument.mock.calls.at(-1)![0] as unknown as (document: {
      uri: mock.Uri;
    }) => void;
    opened({ uri: external });
    await vi.advanceTimersByTimeAsync(200);
    service.dispose();
    service = create();
    await service.refresh();
    await vi.advanceTimersByTimeAsync(30000);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
  it('provides a status check with monitored boards and the next reminder', async () => {
    await service.showStatus();
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('1 pending'),
      expect.objectContaining({ modal: true, detail: expect.stringContaining('/workspace/.todo.kanban') })
    );
  });
  it('keeps alarms unacknowledged until dismissed and does not ring twice during scans', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    expect(reminder().notifiedAt).toBeUndefined();
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(1);
    await service.refresh(false);
    expect(claim).toHaveBeenCalledTimes(1);
    await respondToAlarm('dismiss');
    expect(reminder().notifiedAt).toBeTruthy();
    await service.refresh(false);
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(1);
  });
  it('snoozes a ringing alarm and rings again at its new time', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    await respondToAlarm('snooze');
    expect(reminder().notifiedAt).toBeUndefined();
    expect(reminder().at).toBe(new Date(now + 10 * 60000).toISOString());
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(2);
  });
  it('leaves an alarm active when its response cannot be saved', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    mock.save.mockResolvedValueOnce(false);
    await respondToAlarm('dismiss');
    expect(reminder().notifiedAt).toBeUndefined();
    expect(alarmPanel().dispose).not.toHaveBeenCalled();
    await respondToAlarm('dismiss');
    expect(reminder().notifiedAt).toBeTruthy();
  });
  it('stops alarms for archived or removed reminders', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    const panel = alarmPanel();
    const board = saved();
    board.archive.cards = board.lists[0].cards;
    board.lists[0].cards = [];
    mock.files.set(id, JSON.stringify(board));
    await service.refresh(false);
    expect(panel.dispose).toHaveBeenCalled();
  });
  it('releases unacknowledged alarms on shutdown and restores them on reload', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    const release = await claim.mock.results[0].value;
    service.dispose();
    await Promise.resolve();
    expect(release).toHaveBeenCalled();
    service = create();
    await service.refresh();
    expect(reminder().notifiedAt).toBeUndefined();
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(2);
  });
  it('offers an optional native modal dialog and leaves Cancel unacknowledged', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.configuration['code-kanban.alarm-popup-dialog'] = true;
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      'Alarm: Work item',
      expect.objectContaining({ modal: true }),
      'Snooze 10 min',
      'Dismiss'
    );
    expect(reminder().notifiedAt).toBeUndefined();
    expect(alarmPanel().dispose).not.toHaveBeenCalled();
  });
  it('fires on time, persists delivery, and does not repeat after reload', async () => {
    await service.refresh();
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30000);
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('Work item'),
      'Snooze 10 min',
      'Dismiss'
    );
    expect(reminder().notifiedAt).toBeTruthy();
    service.dispose();
    service = create();
    await service.refresh();
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
  it('delivers overdue reminders on startup and snoozes for the configured time', async () => {
    mock.configuration['code-kanban.reminder-snooze-minutes'] = 7;
    mock.files.set(id, JSON.stringify(boardWith(-1000)));
    mock.window.showInformationMessage.mockResolvedValueOnce('Snooze 7 min');
    await service.refresh();
    await Promise.resolve();
    await service.refresh(false);
    expect(reminder().at).toBe(new Date(now + 7 * 60000).toISOString());
    expect(reminder().notifiedAt).toBeUndefined();
    await vi.advanceTimersByTimeAsync(7 * 60000);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(2);
  });
  it('retries rather than leaving a reminder marked delivered after a failed save', async () => {
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    mock.save.mockResolvedValueOnce(false);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await service.refresh();
      expect(reminder().notifiedAt).toBeUndefined();
      expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
      await service.refresh(false);
      expect(reminder().notifiedAt).toBeTruthy();
      expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
    } finally {
      errors.mockRestore();
    }
  });

  it('preserves other fields and recent external edits when marking a reminder', async () => {
    await service.refresh();
    const board = saved();
    board.lists[0].cards[0].description = 'External change';
    mock.files.set(id, JSON.stringify(board));
    await vi.advanceTimersByTimeAsync(30000);
    expect(saved().unknown).toBe('preserved');
    expect(saved().lists[0].cards[0].description).toBe('External change');
  });
  it('does not snooze a reminder that was changed while the notification was open', async () => {
    let choose!: (action: string) => void;
    mock.window.showInformationMessage.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          choose = resolve;
        })
    );
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    const board = saved();
    board.lists[0].cards[0].reminders[0].at = new Date(now + 86400000).toISOString();
    mock.files.set(id, JSON.stringify(board));
    choose('Snooze 10 min');
    await Promise.resolve();
    await service.refresh(false);
    expect(reminder().at).toBe(new Date(now + 86400000).toISOString());
  });
  it('cancels deleted reminders and pauses archived cards', async () => {
    await service.refresh();
    const board = boardWith();
    board.archive.cards = board.lists[0].cards;
    board.lists[0].cards = [];
    mock.files.set(id, JSON.stringify(board));
    await vi.advanceTimersByTimeAsync(30000);
    expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh(false);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
    const updated = saved();
    updated.lists[0].cards[0].reminders = [];
    mock.files.set(id, JSON.stringify(updated));
    await service.refresh(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  });
  it('schedules nested workspace and master boards without waiting for other popups', async () => {
    mock.files.set(id, 'invalid JSON');
    const nested = 'file:///workspace/team/tasks.kanban',
      master = 'file:///master/master.kanban';
    mock.configuration['code-kanban.master-board'] = master;
    mock.files.set(nested, JSON.stringify(boardWith(-1)));
    mock.files.set(master, JSON.stringify(boardWith(-1)));
    mock.window.showInformationMessage.mockImplementationOnce(() => new Promise(() => {}));
    await service.refresh();
    expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(2);
  });
  it('rechecks saved state after claiming so stale scans cannot replay a dismissed alarm', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    claim.mockImplementationOnce(async () => {
      const board = saved();
      board.lists[0].cards[0].reminders[0].notifiedAt = new Date(now).toISOString();
      mock.files.set(id, JSON.stringify(board));
      return vi.fn(async () => {});
    });
    await service.refresh();
    expect(mock.window.createWebviewPanel).not.toHaveBeenCalled();
  });
  it('shows only one alarm panel when two windows race to deliver the same reminder', async () => {
    const occurrences = new Set<string>();
    claim.mockImplementation(async (key: string) => {
      if (occurrences.has(key)) return undefined;
      occurrences.add(key);
      return async () => {
        occurrences.delete(key);
      };
    });
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    const other = create();
    try {
      await Promise.all([service.refresh(), other.refresh()]);
      expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(1);
      await respondToAlarm('dismiss');
      await other.refresh(false);
      expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(1);
    } finally {
      other.dispose();
    }
  });
  it('holds ownership until the native audio player has stopped during shutdown', async () => {
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    await service.refresh();
    const release = await claim.mock.results[0].value;
    let stopped!: () => void;
    const stopping = new Promise<void>((resolve) => {
      stopped = resolve;
    });
    const spy = vi.spyOn(AlarmPanel.prototype, 'stopAudio').mockReturnValueOnce(stopping);
    try {
      service.dispose();
      await Promise.resolve();
      expect(release).not.toHaveBeenCalled();
      stopped();
      await stopping;
      await Promise.resolve();
      expect(release).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
  it('uses one occurrence identity for two paths pointing at the same physical board', async () => {
    const alias = 'file:///workspace/alias.kanban';
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    mock.files.set(alias, mock.files.get(id)!);
    vi.mocked(realpath).mockImplementation(async () => '/workspace/.todo.kanban');
    const occurrences = new Set<string>();
    claim.mockImplementation(async (key: string) => {
      if (occurrences.has(key)) return undefined;
      occurrences.add(key);
      return async () => {
        occurrences.delete(key);
      };
    });
    mock.configuration['code-kanban.reminder-presentation'] = 'alarm';
    await service.refresh();
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(1);
  });
  it('uses occurrence claims to suppress duplicate delivery in another window', async () => {
    const occurrences = new Set<string>();
    claim.mockImplementation(async (key: string) => {
      if (occurrences.has(key)) return undefined;
      occurrences.add(key);
      return async () => {
        occurrences.delete(key);
      };
    });
    mock.files.set(id, JSON.stringify(boardWith(-1)));
    const other = create();
    try {
      await Promise.all([service.refresh(), other.refresh()]);
      expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
    } finally {
      other.dispose();
    }
  });
  it('preserves optional reminder data through decoding but copies cards without reminders', async () => {
    const board = await fromJson(JSON.stringify(boardWith()));
    expect(board.lists[0].cards[0].reminders).toHaveLength(1);
    expect(copyCard(board.lists, board.lists[0].cards[0])[0].cards[1].reminders).toBeUndefined();
  });
});

vi.mock('../nativeAlarmAudio', () => ({
  NativeAlarmAudio: class {
    play = vi.fn(async () => true);
    stop = vi.fn();
  },
}));

vi.mock('node:fs/promises', () => ({ realpath: vi.fn(async (value: string) => value) }));
