import { TaskContextMenu } from '../components/TaskContextMenu';
import { CatalogHierarchy, CatalogTasks } from '../components/CatalogHierarchy';
import * as React from 'react';
import { styled } from 'styled-components';
import { type WorkItem, searchWorkItems, tasklessWorkItems } from '../../boardCatalog';
import { useBoardNavigation } from '../navigationStore';
import { vscode } from '../../vscode';
import { uuid } from '../utils';

const Container = styled.div`
  padding: 8px;
  height: 100vh;
  overflow-y: auto;
  box-sizing: border-box;
  color: var(--text-color);
  background: var(--main-background-color);
  input {
    box-sizing: border-box;
    color: var(--text-color);
    background: var(--card-background-color);
    border: 1px solid var(--form-border-color);
    padding: 5px;
    min-width: 0;
  }
  button {
    color: var(--text-color);
    background: var(--card-background-color);
    border: 1px solid var(--form-border-color);
    border-radius: 4px;
    padding: 5px;
    cursor: pointer;
  }
  button:disabled {
    opacity: 0.6;
    cursor: default;
  }
  small {
    display: block;
    color: var(--secondary-text-color);
  }
  ul {
    padding: 0;
    list-style: none;
  }
  li {
    margin: 8px 0;
  }
`;

type Draft = { item: WorkItem; rows: Array<{ id: string; title: string }> };

export function TasklessWorkItems() {
  const [{ navigation, loading }] = useBoardNavigation();
  const [query, setQuery] = React.useState('');
  const [draft, setDraft] = React.useState<Draft>();
  const [request, setRequest] = React.useState<string>();
  const [error, setError] = React.useState('');
  const pending = React.useRef<string>();
  const focusRow = React.useRef<string>();
  const items = tasklessWorkItems(searchWorkItems(navigation?.catalog ?? [], query));
  React.useEffect(() => {
    const onMessage = (
      event: MessageEvent<{ type: string; requestId?: string; success?: boolean; error?: string }>
    ) => {
      if (event.data.type !== 'task-batch-result' || !pending.current || event.data.requestId !== pending.current)
        return;
      pending.current = undefined;
      setRequest(undefined);
      if (event.data.success) {
        setDraft(undefined);
        setError('');
      } else setError(event.data.error ?? 'Tasks could not be saved. Your draft has been kept.');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const begin = (item: WorkItem) => {
    if (draft || item.archived) return;
    setDraft({ item, rows: [{ id: uuid(), title: '' }] });
    setError('');
  };
  const appendRow = () => {
    if (!draft || pending.current) return;
    const id = uuid();
    focusRow.current = id;
    setDraft((current) => (current ? { ...current, rows: [...current.rows, { id, title: '' }] } : current));
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || pending.current) return;
    const titles = draft.rows.map((row) => row.title.trim()).filter(Boolean);
    if (!titles.length) {
      setError('Enter at least one task.');
      return;
    }
    const requestId = uuid();
    pending.current = requestId;
    setRequest(requestId);
    setError('');
    vscode.postMessage({
      type: 'add-catalog-tasks',
      requestId,
      targetId: draft.item.boardId,
      listId: draft.item.listId,
      cardId: draft.item.card.id,
      archived: false,
      titles,
    });
  };
  return (
    <Container>
      <input
        type="search"
        aria-label="Search taskless work items"
        placeholder="Search taskless work items"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        style={{ width: '100%' }}
      />
      <small>
        {navigation?.catalogBoardCount ?? 0} cached boards · {items.length} work items without unchecked tasks
      </small>
      {!!navigation?.catalogErrors?.length && (
        <small role="status">Could not read: {navigation.catalogErrors.join(', ')}</small>
      )}
      {navigation?.error && <p role="alert">{navigation.error}</p>}
      {!items.length && <p>{loading ? 'Loading work items…' : 'No matching work items without unchecked tasks.'}</p>}
      {draft && (
        <form aria-label={`Add tasks to ${draft.item.card.title}`} onSubmit={submit}>
          <strong>Add tasks to {draft.item.card.title}</strong>
          <small>
            {draft.item.boardLabel} / {draft.item.listTitle}
          </small>
          <fieldset disabled={!!request} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            {draft.rows.map((row, index) => (
              <div key={row.id} style={{ display: 'flex', gap: 4, margin: '8px 0' }}>
                <input
                  autoFocus={index === 0}
                  ref={(input) => {
                    if (input && focusRow.current === row.id) {
                      input.focus();
                      focusRow.current = undefined;
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      if (!event.nativeEvent.isComposing && row.title.trim()) appendRow();
                    }
                  }}
                  aria-label={`Task ${index + 1}`}
                  placeholder="Task title"
                  value={row.title}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      rows: draft.rows.map((item) =>
                        item.id === row.id ? { ...item, title: event.target.value } : item
                      ),
                    })
                  }
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  aria-label={`Remove task ${index + 1}`}
                  disabled={draft.rows.length === 1}
                  onClick={() => setDraft({ ...draft, rows: draft.rows.filter((item) => item.id !== row.id) })}
                >
                  Remove
                </button>
              </div>
            ))}
            <button type="button" onClick={appendRow}>
              Add another task
            </button>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="submit">{request ? 'Saving…' : 'Submit'}</button>
              <button
                type="button"
                onClick={() => {
                  setDraft(undefined);
                  setError('');
                }}
              >
                Cancel
              </button>
            </div>
          </fieldset>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
      <CatalogHierarchy items={items}>
        {(item) => (
          <div>
            <button
              type="button"
              disabled={loading || !!draft || item.archived}
              onClick={() => begin(item)}
              style={{ width: '100%', textAlign: 'left', overflowWrap: 'anywhere' }}
            >
              {item.card.title}
            </button>
            <small>
              {item.boardLabel} / {item.listTitle}
              {item.archived ? ' / Archived (read-only)' : ''}
            </small>
            {!!item.card.checkboxes.length && (
              <CatalogTasks item={item}>
                <ul>
                  {item.card.checkboxes.map((task) => (
                    <li key={task.id}>
                      <TaskContextMenu
                        title={task.title}
                        onDelete={() =>
                          vscode.postMessage({
                            type: 'delete-catalog-task',
                            targetId: item.boardId,
                            listId: item.listId,
                            cardId: item.card.id,
                            archived: item.archived,
                            taskId: task.id,
                          })
                        }
                        enabled={!loading && !item.archived}
                        onConvert={() =>
                          vscode.postMessage({
                            type: 'convert-catalog-task',
                            targetId: item.boardId,
                            listId: item.listId,
                            cardId: item.card.id,
                            archived: item.archived,
                            taskId: task.id,
                          })
                        }
                      >
                        <input type="checkbox" checked={task.checked} disabled aria-label={`Complete ${task.title}`} />
                        <span style={{ textDecoration: 'line-through' }}>{task.title}</span>
                      </TaskContextMenu>
                    </li>
                  ))}
                </ul>
              </CatalogTasks>
            )}
          </div>
        )}
      </CatalogHierarchy>
    </Container>
  );
}
