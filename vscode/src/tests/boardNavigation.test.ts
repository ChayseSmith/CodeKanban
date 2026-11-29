import { describe, expect, it } from 'vitest';
import { buildBoardBreadcrumbs, type BoardNavigation } from '../boardNavigation';

const entry = (relativePath: string) => ({ id: `file:///workspace/${relativePath}`, relativePath, exists: true });
const navigation = (selected: string): BoardNavigation => ({
  mode: 'workspace',
  boardId: entry(selected).id,
  rootBoardId: entry('.todo.kanban').id,
  rootLabel: 'Workspace Root',
  rootPath: '/workspace',
  workspaceRoots: [],
  workspaceRootId: '',
  masterConfigured: true,
  collapsedLists: {},
  boards: ['.todo.kanban', 'team/.todo.kanban', 'team/project/tasks.kanban', 'other/.todo.kanban'].map(entry),
});

describe('board breadcrumbs', () => {
  it('shows parent boards and narrows dropdowns to their descendants', () => {
    const crumbs = buildBoardBreadcrumbs(navigation('team/project/tasks.kanban'));
    expect(crumbs.map((crumb) => crumb.label)).toEqual(['Workspace Root', 'team', 'project / tasks.kanban']);
    expect(crumbs[0].choices).toHaveLength(4);
    expect(crumbs[1].choices.map((board) => board.relativePath)).toEqual([
      'team/.todo.kanban',
      'team/project/tasks.kanban',
    ]);
    expect(crumbs[2].boardId).toBe(entry('team/project/tasks.kanban').id);
  });

  it('skips folders with no boards while retaining their relative path in the label', () => {
    const state = navigation('team/project/tasks.kanban');
    state.boards = state.boards.filter((board) => board.relativePath !== 'team/.todo.kanban');
    expect(buildBoardBreadcrumbs(state).map((crumb) => crumb.label)).toEqual([
      'Workspace Root',
      'team/project / tasks.kanban',
    ]);
  });

  it('distinguishes another board in the root directory and supports master roots', () => {
    const state = navigation('release.kanban');
    state.boards.push(entry('release.kanban'));
    state.rootLabel = 'Master Root';
    state.mode = 'master';
    expect(buildBoardBreadcrumbs(state).map((crumb) => crumb.label)).toEqual(['Master Root', 'release.kanban']);
  });
});
