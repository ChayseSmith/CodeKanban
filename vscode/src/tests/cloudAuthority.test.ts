import { describe, expect, it } from 'vitest';
import * as vscode from 'vscode';
import { CloudService } from '../cloud/service';
import { CloudFileSystem } from '../cloud/filesystem';

describe('cloud URI account matching', () => {
  it('opens and permits a board after VS Code normalizes the account authority', () => {
    const service = Object.create(CloudService.prototype) as CloudService;
    Object.assign(service, {
      account: 'MixedCaseAccount',
      onDidChange: () => new vscode.Disposable(() => undefined),
      boards: () => new Map([['board', { id: 'board', columns: [] }]]),
      writable: () => true,
      snapshot: () => ({ board: { id: 'board', columns: [] }, records: {} }),
    });
    const uri = vscode.Uri.parse('kanban-cloud://mixedcaseaccount/boards/board.kanban');
    const filesystem = new CloudFileSystem(service);
    expect(service.key(uri)).toBe('board');
    expect(service.canConfigure(uri)).toBe(true);
    expect(JSON.parse(Buffer.from(filesystem.readFile(uri)).toString()).lists).toEqual([]);
    expect(filesystem.stat(uri).permissions).toBeUndefined();
    expect(() => filesystem.readFile(vscode.Uri.parse('kanban-cloud://anotheraccount/boards/board.kanban'))).toThrow();
    filesystem.dispose();
  });
});
