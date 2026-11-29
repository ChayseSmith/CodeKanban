import { beforeEach, expect, it, vi } from 'vitest';
import { exportAudit, serializeAudit } from '../auditExport';
import { newCard } from '../kanban/models/kanban';
import * as mock from './vscodeMock';

const entries = [{
  id: 'event', at: '2026-11-12T12:00:00Z', boardId: 'board', boardLabel: 'Team, "A"',
  action: 'Changed', column: 'Done', card: { ...newCard('story', 'done'), title: 'A, "story"', description: 'first\nsecond' },
}];

beforeEach(() => { vi.clearAllMocks(); mock.files.clear(); });

it('preserves full snapshots in JSON and escapes CSV fields and snapshot data', () => {
  expect(JSON.parse(serializeAudit(entries, 'json'))).toEqual(entries);
  const csv = serializeAudit(entries, 'csv');
  expect(csv).toContain('"Team, ""A"""');
  expect(csv).toContain('"A, ""story"""');
  expect(csv).toContain('"first\nsecond"');
  expect(csv).toContain('""description"":""first\\nsecond""');
  expect(serializeAudit([], 'csv').split('\r\n')).toHaveLength(2);
});

it('writes the selected format to the chosen location and honors cancellation', async () => {
  const uri = mock.Uri.parse('file:///workspace/history.json');
  mock.window.showSaveDialog.mockResolvedValueOnce(uri);
  await exportAudit(entries, 'json');
  expect(JSON.parse(mock.files.get(uri.toString())!)).toEqual(entries);
  expect(mock.window.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({ filters: { 'JSON files': ['json'] } }));
  mock.window.showSaveDialog.mockResolvedValueOnce(undefined);
  await exportAudit(entries, 'csv');
  expect(mock.files.size).toBe(1);
});

it('reports write failures', async () => {
  mock.window.showSaveDialog.mockResolvedValueOnce(mock.Uri.parse('file:///workspace/history.csv'));
  vi.mocked(mock.workspace.fs.writeFile).mockRejectedValueOnce(new Error('disk error'));
  await exportAudit(entries, 'csv');
  expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('disk error'));
});
