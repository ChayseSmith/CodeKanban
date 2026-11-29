import { describe, expect, it, vi } from 'vitest';
import { promptWorkItemBookmark } from '../bookmarkDialog';
import * as mock from './vscodeMock';

describe('bookmark dialog', () => {
  it('accepts a valid work item and title, then closes', async () => {
    const result = promptWorkItemBookmark([{ cardId: 'card', label: 'Story', description: 'To Do' }],
      mock.Uri.parse('file:///workspace/example.ts') as never, new mock.Position(4, 2) as never);
    const panel = mock.window.createWebviewPanel.mock.results.at(-1)!.value;
    const receive = panel.webview.onDidReceiveMessage.mock.calls[0][0];
    receive({ type: 'submit', cardId: 'unknown', title: 'Title' });
    expect(panel.dispose).not.toHaveBeenCalled();
    receive({ type: 'submit', cardId: 'card', title: '  Title  ' });
    await expect(result).resolves.toEqual({ cardId: 'card', title: 'Title' });
    expect(panel.dispose).toHaveBeenCalled();
  });
  it('cancels without a result when closed', async () => {
    const result = promptWorkItemBookmark([{ cardId: 'card', label: 'Story', description: 'To Do' }],
      mock.Uri.parse('file:///workspace/example.ts') as never, new mock.Position(4, 2) as never);
    mock.window.createWebviewPanel.mock.results.at(-1)!.value.dispose();
    await expect(result).resolves.toBeUndefined();
  });
});
