// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkItemBookmarks } from '../kanban/components/WorkItemBookmarks';

const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../vscode', () => ({ vscode: { postMessage } }));
afterEach(cleanup);

it('shows the decoded filename and line while opening the original bookmark target', () => {
  const bookmark = { id: 'one', uri: 'file:///C:/folder/My%20file.ts', line: 41, character: 7 };
  render(<WorkItemBookmarks bookmarks={[bookmark]} readOnly={false} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'My file.ts:42' }));
  expect(postMessage).toHaveBeenCalledWith({ type: 'open-work-item-bookmark', ...bookmark });
});

it('shows a saved title and keeps the original bookmark target', () => {
  const bookmark = { id: 'two', uri: 'file:///workspace/example.ts', line: 1, character: 3, title: 'My place' };
  render(<WorkItemBookmarks bookmarks={[bookmark]} readOnly={false} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'My place' }));
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'open-work-item-bookmark', ...bookmark });
});

it('renames a bookmark without changing its target and allows cancelling', () => {
  const bookmark = { id: 'one', uri: 'file:///workspace/example.ts', line: 4, character: 7 };
  const onChange = vi.fn();
  render(<WorkItemBookmarks bookmarks={[bookmark]} readOnly={false} onChange={onChange} />);
  fireEvent.contextMenu(screen.getByRole('button', { name: 'example.ts:5' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  const input = screen.getByLabelText('Bookmark title');
  expect((input as HTMLInputElement).value).toBe('example.ts:5');
  fireEvent.change(input, { target: { value: '  Important location  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onChange).toHaveBeenCalledWith([{ ...bookmark, title: 'Important location' }]);
  fireEvent.contextMenu(screen.getByRole('button', { name: 'example.ts:5' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onChange).toHaveBeenCalledTimes(1);
});

it('does not offer rename in read-only mode', () => {
  render(<WorkItemBookmarks bookmarks={[{ id: 'one', uri: 'file:///a.ts', line: 0, character: 0 }]}
    readOnly={true} onChange={vi.fn()} />);
  fireEvent.contextMenu(screen.getByRole('button', { name: 'a.ts:1' }));
  expect(screen.queryByRole('menuitem', { name: 'Rename' })).toBeNull();
});
