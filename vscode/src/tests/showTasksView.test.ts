import { beforeEach, describe, expect, it, vi } from 'vitest';
import { showTasksView } from '../showTasksView';
import * as mock from './vscodeMock';

describe('native Tasks view visibility', () => {
  let state: Map<string, unknown>;
  let context: Parameters<typeof showTasksView>[0];
  beforeEach(() => {
    vi.clearAllMocks();
    mock.commands.executeCommand.mockReset();
    state = new Map();
    mock.configuration['code-kanban.activity-bar-mode'] = 'panel';
    context = {
      workspaceState: {
        get: (key: string) => state.get(key),
        update: async (key: string, value: unknown) => {
          state.set(key, value);
        },
      },
    } as never;
  });
  it('reveals the newly split Tasks view once, without repeatedly reopening a user-hidden view', async () => {
    await showTasksView(context, true);
    expect(mock.commands.executeCommand).toHaveBeenCalledWith('code-kanban.tasks-view.focus');
    await showTasksView(context, true);
    expect(mock.commands.executeCommand).toHaveBeenCalledTimes(1);
  });
  it('allows Show Tasks to reopen the view after the initial reveal', async () => {
    await showTasksView(context, true);
    await showTasksView(context);
    expect(mock.commands.executeCommand).toHaveBeenCalledTimes(2);
  });
  it('does not migrate shortcut mode or mark a failed reveal as complete', async () => {
    mock.configuration['code-kanban.activity-bar-mode'] = 'shortcut';
    await showTasksView(context, true);
    expect(mock.commands.executeCommand).not.toHaveBeenCalled();
    mock.configuration['code-kanban.activity-bar-mode'] = 'panel';
    mock.commands.executeCommand.mockRejectedValueOnce(new Error('view unavailable') as never);
    await expect(showTasksView(context, true)).rejects.toThrow('view unavailable');
    expect(state.size).toBe(0);
  });
});
