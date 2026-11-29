import * as React from 'react';
import { createPortal } from 'react-dom';
import { styled } from 'styled-components';
import { useCardContextMenu } from './CardContextMenu';
import { Dialog, Field, Overlay } from './WorkItemParent';
import { vscode } from '../../vscode';
import { type Bookmark } from '../models/kanban';

const Bookmarks = styled.section`
  ul { list-style: none; padding: 0; }
  li { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
  button {
    color: var(--text-color);
    background: var(--list-background-color);
    border: 1px solid var(--vscode-button-border, transparent);
    border-radius: 6px;
    padding: 6px 8px;
    font: inherit;
    cursor: pointer;
  }
  button:hover { background: var(--vscode-toolbar-hoverBackground, var(--list-background-color)); }
  button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
`;

function bookmarkLabel(uri: string, line: number) {
  const path = uri.split(/[?#]/, 1)[0];
  const leaf = path.split(/[\\/]/).pop() || path;
  try { return `${decodeURIComponent(leaf)}:${line + 1}`; }
  catch { return `${leaf}:${line + 1}`; }
}

export function WorkItemBookmarks({
  bookmarks,
  readOnly,
  onChange,
}: {
  bookmarks: Bookmark[];
  readOnly: boolean;
  onChange: (bookmarks: Bookmark[]) => void;
}) {
  return (
    <Bookmarks aria-label="File bookmarks" onClick={(event) => event.stopPropagation()}>
      <strong>File bookmarks</strong>
      {bookmarks.length === 0 ? (
        <p>No file bookmarks.</p>
      ) : (
        <ul>
          {bookmarks.map((bookmark) => (
            <BookmarkRow key={bookmark.id} bookmark={bookmark} readOnly={readOnly} onChange={onChange} bookmarks={bookmarks} />
          ))}
        </ul>
      )}
    </Bookmarks>
  );
}

function BookmarkRow({ bookmark, bookmarks, readOnly, onChange }: {
  bookmark: Bookmark; bookmarks: Bookmark[]; readOnly: boolean; onChange: (bookmarks: Bookmark[]) => void;
}) {
  const label = bookmark.title || bookmarkLabel(bookmark.uri, bookmark.line);
  const [renaming, setRenaming] = React.useState(false);
  const [title, setTitle] = React.useState(label);
  const input = React.useRef<HTMLInputElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (renaming) { input.current?.focus(); input.current?.select(); }
  }, [renaming]);
  const close = () => { setRenaming(false); button.current?.focus(); };
  const { handlers, contextMenu } = useCardContextMenu({
    title: label,
    enabled: !readOnly,
    extraActions: [{ label: 'Rename', onSelect: () => { setTitle(label); setRenaming(true); } }],
  });
  return (
    <li>
      <button ref={button} type="button" title={bookmark.uri} {...handlers}
        onClick={() => vscode.postMessage({ type: 'open-work-item-bookmark', ...bookmark })}>
        {label}
      </button>
      {!readOnly && <button type="button" aria-label={`Remove bookmark ${bookmarkLabel(bookmark.uri, bookmark.line)}`}
        onClick={() => onChange(bookmarks.filter((entry) => entry.id !== bookmark.id))}>Remove</button>}
      {contextMenu}
      {renaming && !readOnly && createPortal(
        <Overlay onClick={(event) => { event.stopPropagation(); close(); }}>
          <Dialog role="dialog" aria-modal="true" aria-label="Rename bookmark"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); close(); } }}>
            <form onSubmit={(event) => {
              event.preventDefault();
              const nextTitle = title.trim();
              if (!nextTitle) return;
              onChange(bookmarks.map((entry) => entry.id === bookmark.id ? { ...entry, title: nextTitle } : entry));
              close();
            }}>
              <Field>Bookmark title<input ref={input} value={title} maxLength={300} required
                onChange={(event) => setTitle(event.target.value)} /></Field>
              <button type="button" onClick={close}>Cancel</button>{' '}
              <button type="submit" disabled={!title.trim()}>Save</button>
            </form>
          </Dialog>
        </Overlay>, document.body
      )}
    </li>
  );
}
