import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('tags sidebar edits with the loaded board identity while preserving editor messages', async () => {
  const postMessage = vi.fn();
  vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage }));
  const transport = await import('../vscode');
  transport.vscode.postMessage({ type: 'load' });
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'load' });
  transport.setMessageBoardId('file:///workspace/nested/tasks.kanban');
  transport.vscode.postMessage({ type: 'edit', kanban: {} });
  expect(postMessage).toHaveBeenLastCalledWith({
    type: 'edit',
    kanban: {},
    boardId: 'file:///workspace/nested/tasks.kanban',
  });
  transport.setMessageBoardId('file:///master/master.kanban');
  transport.vscode.postMessage({ type: 'set-collapse-state', collapsedLists: {} });
  expect(postMessage.mock.calls.at(-1)![0].boardId).toBe('file:///master/master.kanban');
});
