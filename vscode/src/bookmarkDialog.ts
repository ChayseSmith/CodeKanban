import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';

type Choice = { label: string; description: string; cardId: string };

export function promptWorkItemBookmark(
  choices: Choice[], uri: vscode.Uri, position: vscode.Position
): Promise<{ cardId: string; title: string } | undefined> {
  const panel = vscode.window.createWebviewPanel('code-kanban.bookmark', 'Add Work Item Bookmark', vscode.ViewColumn.Active, {
    enableScripts: true,
    retainContextWhenHidden: true,
  });
  const nonce = randomUUID().replaceAll('-', '');
  const data = JSON.stringify({ choices, title: `${uri.path.split('/').pop() || 'File'}:${position.line + 1}` })
    .replaceAll('<', '\\u003c');
  panel.webview.html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
    <style>
      body { color: var(--vscode-foreground); font: var(--vscode-font-size) var(--vscode-font-family); padding: 24px; }
      main { max-width: 500px; margin: 4vh auto; background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-editorWidget-border, transparent); border-radius: 6px; padding: 20px; box-shadow: 0 4px 16px var(--vscode-widget-shadow); }
      h1 { font-size: 1.25em; margin: 0 0 20px; } label { display: block; margin: 16px 0 6px; }
      input, select { box-sizing: border-box; width: 100%; padding: 7px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); font: inherit; }
      input:focus, select:focus, button:focus-visible { outline: 1px solid var(--vscode-focusBorder); }
      .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
      button { border: 0; padding: 7px 14px; font: inherit; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
      button:hover { background: var(--vscode-button-hoverBackground); } button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
    </style></head><body><main role="dialog" aria-labelledby="heading"><h1 id="heading">Add Work Item Bookmark</h1>
    <form id="form"><label for="card">Work item</label><select id="card" required></select>
    <label for="title">Bookmark title</label><input id="title" required maxlength="300">
    <div class="actions"><button class="secondary" type="button" id="cancel">Cancel</button><button type="submit">Add Bookmark</button></div></form></main>
    <script nonce="${nonce}">const vscode = acquireVsCodeApi(); const data = ${data};
      const select = document.getElementById('card'); const title = document.getElementById('title');
      const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose a work item'; placeholder.disabled = true; placeholder.selected = true; select.append(placeholder);
      for (const choice of data.choices) { const option = document.createElement('option'); option.value = choice.cardId; option.textContent = choice.label + ' — ' + choice.description; select.append(option); }
      title.value = data.title; select.focus();
      document.getElementById('form').addEventListener('submit', event => { event.preventDefault(); if (!title.value.trim()) { title.focus(); return; } vscode.postMessage({ type: 'submit', cardId: select.value, title: title.value.trim() }); });
      document.getElementById('cancel').addEventListener('click', () => vscode.postMessage({ type: 'cancel' }));
      document.addEventListener('keydown', event => { if (event.key === 'Escape') vscode.postMessage({ type: 'cancel' }); });
    </script></body></html>`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result?: { cardId: string; title: string }) => {
      if (settled) return;
      settled = true;
      resolve(result);
      panel.dispose();
    };
    panel.onDidDispose(() => finish());
    panel.webview.onDidReceiveMessage((message: unknown) => {
      if (!message || typeof message !== 'object') return;
      const value = message as { type?: unknown; cardId?: unknown; title?: unknown };
      if (value.type === 'cancel') return finish();
      if (value.type === 'submit' && typeof value.cardId === 'string' && choices.some((choice) => choice.cardId === value.cardId)
        && typeof value.title === 'string' && value.title.trim() && value.title.length <= 300)
        finish({ cardId: value.cardId, title: value.title.trim() });
    });
  });
}
