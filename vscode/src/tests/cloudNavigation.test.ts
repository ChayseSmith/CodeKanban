import { describe, it, expect } from 'vitest';
import * as vscode from 'vscode';
import { attachWorkspace, workspaceEntries } from '../cloud/migration';
import { buildBoardBreadcrumbs, type BoardNavigation } from '../boardNavigation';
import type { CloudService } from '../cloud/service';
import { window } from './vscodeMock';

function fixture() {
  const folder = vscode.Uri.parse('file:///workspace');
  const values = new Map<string, any>();
  const boards = new Map<string, any>([
    [
      'root',
      {
        id: 'root',
        name: 'Root',
        parent: '',
        vscodeWorkspaceId: 'group',
        vscodeRelativePath: '.todo.kanban',
        vscodeWorkspaceName: 'Original',
      },
    ],
    [
      'child',
      {
        id: 'child',
        name: 'Child',
        parent: 'root',
        vscodeWorkspaceId: 'group',
        vscodeRelativePath: 'project/.todo.kanban',
        vscodeWorkspaceName: 'Original',
      },
    ],
    ['phone', { id: 'phone', name: 'Phone board', parent: 'child' }],
    [
      'other',
      {
        id: 'other',
        name: 'Other workspace',
        parent: '',
        vscodeWorkspaceId: 'other-group',
        vscodeRelativePath: '.todo.kanban',
        vscodeWorkspaceName: 'Other',
      },
    ],
  ]);
  const state = {
    get: (key: string, fallback?: any) => values.get(key) ?? fallback,
    update: async (key: string, value: any) => {
      values.set(key, value);
    },
  };
  const service = {
    context: { globalState: state, workspaceState: state },
    uid: () => 'user',
    boards: () => boards,
    parentKey: (_key: string, board: any) => board.parent,
    uri: (key: string) => vscode.Uri.parse('kanban-cloud://user/boards/' + key + '.kanban'),
    mapped: (uri: vscode.Uri) => values.get('code-kanban.cloud-files')?.[uri.toString()],
    mappedUri: (uri: vscode.Uri) => {
      const mapped = values.get('code-kanban.cloud-files')?.[uri.toString()];
      return mapped ? vscode.Uri.parse('kanban-cloud://user/boards/' + mapped.id + '.kanban') : uri;
    },
  } as unknown as CloudService;
  return { folder, service, values };
}
describe('cloud workspace navigation', () => {
  it('attaches the root on another machine without replacing local backup contents', async () => {
    const { folder, service } = fixture();
    window.showQuickPick.mockResolvedValueOnce({ id: 'group' } as never);
    await attachWorkspace(service, folder);
    const original = vscode.Uri.joinPath(folder, '.todo.kanban');
    expect(service.mappedUri(original).toString()).toBe(service.uri('root').toString());
    const entries = workspaceEntries(service, folder, [
      { id: original.toString(), relativePath: '.todo.kanban', exists: true },
    ]);
    expect(entries.filter((entry) => entry.relativePath === '.todo.kanban')).toHaveLength(1);
    expect(entries.some((entry) => entry.id === service.uri('other').toString())).toBe(false);
    expect(entries.find((entry) => entry.id === service.uri('phone').toString())?.relativePath).toBe(
      'project/Phone board/.todo.kanban'
    );
  });
  it('uses migrated relative paths and native parent links in breadcrumbs', async () => {
    const { folder, service } = fixture();
    window.showQuickPick.mockResolvedValueOnce({ id: 'group' } as never);
    await attachWorkspace(service, folder);
    const boards = workspaceEntries(service, folder, []);
    const crumbs = buildBoardBreadcrumbs({
      boards,
      boardId: service.uri('phone').toString(),
      rootBoardId: service.uri('root').toString(),
      rootLabel: 'Workspace Root',
    } as BoardNavigation);
    expect(crumbs.map((crumb) => crumb.boardId)).toEqual(
      ['root', 'child', 'phone'].map((key) => service.uri(key).toString())
    );
  });
  it('separates original workspace paths in the all-cloud workspace', () => {
    const { service } = fixture();
    const entries = workspaceEntries(service, vscode.Uri.parse('kanban-cloud://user/'), []);
    const roots = entries.filter((entry) => ['root', 'other'].some((key) => entry.id === service.uri(key).toString()));
    expect(new Set(roots.map((entry) => entry.relativePath)).size).toBe(2);
    expect(entries[0].relativePath).toBe('.todo.kanban');
  });
});
