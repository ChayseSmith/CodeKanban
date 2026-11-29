import * as vscode from 'vscode';
import { buildInitialKanban } from './buildInitialKanban';
import { fromJson, type Kanban } from './kanban/models/kanban';

/** Validate before any file is created; each call returns an independent copy. */
export async function createDefaultBoard(resource?: vscode.Uri): Promise<Kanban> {
  const configuration = vscode.workspace.getConfiguration(undefined, resource);
  const template = configuration.get<unknown>('code-kanban.default-template');
  if (template !== undefined && template !== null) {
    try {
      const json = JSON.stringify(template);
      await fromJson(json);
      return JSON.parse(json) as Kanban;
    } catch (error) {
      throw new Error(
        `Invalid code-kanban.default-template: ${error instanceof Error ? error.message : String(error)}. No board was created.`
      );
    }
  }
  return buildInitialKanban(configuration.get<string[]>('code-kanban.default-lists') ?? []);
}
