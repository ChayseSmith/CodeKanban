import { type AuditEntry } from './auditHistory';
import { type WorkItem, type SidebarSections } from './boardCatalog';

export type BoardEntry = {
  id: string;
  relativePath: string;
  exists: boolean;
};

export type BoardNavigation = {
  auditAllBoards?: boolean;
  auditEntries?: AuditEntry[];
  sourceBoards?: Array<{ id: string; label: string; text: string }>;
  columnCounts?: Record<string, number[]>;
  columnColors?: Record<string, Array<string | undefined>>;
  workspaceBoardId?: string;
  masterBoardId?: string;
  mode: 'workspace' | 'master';
  boardId: string;
  rootBoardId: string;
  rootLabel: string;
  rootPath: string;
  boards: BoardEntry[];
  workspaceRoots: Array<{ id: string; label: string }>;
  workspaceRootId: string;
  masterConfigured: boolean;
  collapsedLists: Record<string, boolean>;
  error?: string;
  warning?: string;
  catalog?: WorkItem[];
  catalogErrors?: string[];
  catalogBoardCount?: number;
  sections?: SidebarSections;
};

export function boardStoryCounts(counts: number[] | undefined): string | undefined {
  return counts === undefined
    ? undefined
    : `${counts.length ? counts.join('/') : '0'} of ${counts.reduce((sum, count) => sum + count, 0)}`;
}

export type BoardBreadcrumb = {
  label: string;
  boardId: string;
  choices: BoardEntry[];
};

export const folderOf = (board: BoardEntry): string => board.relativePath.split('/').slice(0, -1).join('/');

export function buildBoardBreadcrumbs(navigation: BoardNavigation): BoardBreadcrumb[] {
  const { boards, boardId, rootBoardId, rootLabel } = navigation;
  const selected = boards.find((board) => board.id === boardId);
  const result: BoardBreadcrumb[] = [{ label: rootLabel, boardId: rootBoardId, choices: boards }];
  if (!selected) return result;

  const segments = folderOf(selected).split('/').filter(Boolean);
  let previousFolder = '';
  for (let depth = 1; depth <= segments.length; depth++) {
    const folder = segments.slice(0, depth).join('/');
    const candidates = boards.filter((board) => folderOf(board) === folder);
    const target =
      candidates.find((board) => board.id === boardId) ??
      candidates.find((board) => board.relativePath.endsWith('/.todo.kanban')) ??
      candidates[0];
    if (!target) continue;
    const label = folder.slice(previousFolder ? previousFolder.length + 1 : 0);
    result.push({
      label:
        target.id === boardId && !selected.relativePath.endsWith('/.todo.kanban')
          ? `${label} / ${selected.relativePath.split('/').slice(-1)[0]}`
          : label,
      boardId: target.id,
      choices: boards.filter((board) => folderOf(board) === folder || folderOf(board).startsWith(`${folder}/`)),
    });
    previousFolder = folder;
  }

  if (boardId !== rootBoardId && segments.length === 0) {
    result.push({ label: selected.relativePath.split('/').slice(-1)[0], boardId, choices: [] });
  }
  return result;
}
