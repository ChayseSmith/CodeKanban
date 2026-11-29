import * as vscode from 'vscode';
import { type AuditEntry } from './auditHistory';

export type AuditExportFormat = 'json' | 'csv';

/** Include the complete snapshot as JSON in CSV, alongside convenient searchable columns. */
export function serializeAudit(entries: AuditEntry[], format: AuditExportFormat): string {
  if (format === 'json') return JSON.stringify(entries, null, 2) + '\n';
  const columns = ['id', 'at', 'boardId', 'boardLabel', 'column', 'action', 'previousBoardId', 'ownerBoardId', 'cardId', 'cardTitle', 'cardDescription', 'card'];
  const quote = (value: unknown) => {
    const text = value == null ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = entries.map((entry) => [
    entry.id, entry.at, entry.boardId, entry.boardLabel, entry.column, entry.action,
    entry.previousBoardId, entry.ownerBoardId, entry.card?.id, entry.card?.title,
    entry.card?.description, entry.card ? JSON.stringify(entry.card) : '',
  ].map(quote).join(','));
  return [columns.join(','), ...rows].join('\r\n') + '\r\n';
}

export async function exportAudit(entries: AuditEntry[], format: AuditExportFormat): Promise<void> {
  try {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    const destination = await vscode.window.showSaveDialog({
      title: `Export audit history as ${format.toUpperCase()}`,
      saveLabel: 'Export',
      defaultUri: root ? vscode.Uri.joinPath(root, `audit-history.${format}`) : undefined,
      filters: format === 'json' ? { 'JSON files': ['json'] } : { 'CSV files': ['csv'] },
    });
    if (!destination) return;
    await vscode.workspace.fs.writeFile(destination, new TextEncoder().encode(serializeAudit(entries, format)));
    void vscode.window.showInformationMessage(`Exported ${entries.length} audit ${entries.length === 1 ? 'entry' : 'entries'}.`);
  } catch (error) {
    void vscode.window.showErrorMessage(`Could not export audit history: ${String(error)}`);
  }
}
