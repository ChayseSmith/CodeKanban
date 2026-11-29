import { effectiveDueDate } from '../dueDate';
import { DeadlineSummary } from '../components/DeadlineField';
import { WorkItemQueryControls } from '../components/WorkItemQueryControls';
import { applyQuery, emptyQuery, type WorkItemQuery } from '../workItemQuery';
import * as React from 'react';
import { styled } from 'styled-components';
import { auditOwnerBoard, type AuditEntry } from '../../auditHistory';
import { useBoardNavigation } from '../navigationStore';
import { vscode } from '../../vscode';
const View = styled.div`
  height: 100vh;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--main-background-color);
`;
const Container = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 8px;
  box-sizing: border-box;
  color: var(--text-color);
  background: var(--main-background-color);
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  header > div {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    border: 0;
    padding: 8px 0;
    margin: 0;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1 1 180px;
    font-size: 0.8rem;
  }
  input {
    box-sizing: border-box;
    width: 100%;
    padding: 5px;
    color: var(--text-color);
    background: var(--primary-background-color);
    border: 1px solid var(--form-border-color);
  }
  article {
    margin: 12px 0;
  }
  small,
  time {
    display: block;
    color: var(--secondary-text-color);
    font-size: 0.75rem;
    overflow-wrap: anywhere;
  }
`;
const MiniCard = styled.button`
  display: block;
  width: 100%;
  box-sizing: border-box;
  text-align: left;
  padding: 8px;
  margin-top: 4px;
  border: 1px solid var(--form-border-color);
  border-radius: 4px;
  color: var(--text-color);
  background: var(--card-background-color);
  cursor: pointer;
  font: inherit;
  font-size: 0.85rem;
  overflow-wrap: anywhere;
  strong {
    display: block;
    color: var(--main-color);
    font-weight: 400;
  }
  &:hover:not(:disabled) {
    border-color: var(--primary-color);
  }
  &:disabled {
    cursor: default;
  }
  p {
    margin: 4px 0;
    color: var(--secondary-text-color);
    font-size: 0.75rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
`;
export function filterAudit(
  entries: AuditEntry[],
  start: string,
  end: string,
  query: string,
  options: WorkItemQuery = emptyQuery()
) {
  const from = start ? new Date(start).getTime() : -Infinity;
  const to = end ? new Date(end).getTime() : Infinity;
  const timed = entries
    .filter((entry) => {
      const at = new Date(entry.at).getTime();
      return at >= from && at <= to;
    })
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return applyQuery(
    timed,
    (entry) => ({
      card: entry.card,
      board: entry.boardLabel,
      column: entry.column,
      action: entry.action,
      time: entry.at,
    }),
    { ...options, search: query }
  );
}
function localDateTime(date: Date) {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}
export function AuditHistory() {
  const [{ navigation, loading }] = useBoardNavigation();
  const [defaults] = React.useState(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { start: localDateTime(midnight), end: localDateTime(now) };
  });
  const [start, setStart] = React.useState(defaults.start);
  const [end, setEnd] = React.useState(defaults.end);
  const [viewQuery, setViewQuery] = React.useState(emptyQuery);
  const invalid = !!start && !!end && new Date(start).getTime() > new Date(end).getTime();
  const entries = invalid ? [] : filterAudit(navigation?.auditEntries ?? [], start, end, viewQuery.search, viewQuery);
  return (
    <View aria-label="Audit History">
      <WorkItemQueryControls
        value={viewQuery}
        onChange={setViewQuery}
        searchLabel="Search audit history"
        audit
        onClear={() => {
          setStart('');
          setEnd('');
        }}
      />
    <Container>
      <header>
        <strong>Audit History</strong>
        <div>
        <button type="button" disabled={loading || invalid} onClick={() => vscode.postMessage({ type: 'export-audit', format: 'json', entries })}>
          Export JSON
        </button>{' '}
        <button type="button" disabled={loading || invalid} onClick={() => vscode.postMessage({ type: 'export-audit', format: 'csv', entries })}>
          Export CSV
        </button>{' '}
        <button type="button" disabled={loading} onClick={() => vscode.postMessage({ type: 'refresh-audit' })}>
          Refresh
        </button>
        </div>
      </header>
      <label style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
        <input
          type="checkbox"
          style={{ width: 'auto' }}
          checked={navigation?.auditAllBoards ?? false}
          onChange={(event) => vscode.postMessage({ type: 'set-audit-scope', allBoards: event.target.checked })}
        />
        All boards accessible to this workspace
      </label>
      <small>{navigation?.auditAllBoards ? 'Showing all boards' : 'Showing the active board only'}</small>
      <fieldset>
        <label>
          Start time
          <input type="datetime-local" step="0.001" value={start} onChange={(event) => setStart(event.target.value)} />
        </label>
        <label>
          End time
          <input type="datetime-local" step="0.001" value={end} onChange={(event) => setEnd(event.target.value)} />
        </label>
      </fieldset>
      {invalid && <p role="alert">Start time must be before end time.</p>}
      <small>{entries.length} matching actions</small>
      {!entries.length && !invalid && <p>No actions in this time range.</p>}
      {entries.map((entry) => {
        const candidates = navigation?.catalog?.filter((item) => item.card.id === entry.card?.id) ?? [];
        const owner =
          candidates.find(
            (item) => item.boardId === (entry.ownerBoardId ?? auditOwnerBoard(entry, navigation?.auditEntries ?? []))
          ) ?? (candidates.length === 1 ? candidates[0] : undefined);
        return (
          <article key={entry.id}>
            <time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
            <small>{entry.action}</small>
            <small>
              {entry.boardLabel}
              {entry.column ? ` / ${entry.column}` : ''}
            </small>
            <MiniCard
              type="button"
              aria-label={entry.card ? `Reveal ${entry.card.title}` : 'Board action'}
              disabled={!entry.card || !owner || loading}
              title={
                entry.card && !owner
                  ? 'Work item deleted or board unavailable'
                  : 'Reveal work item on its current board'
              }
              onClick={() => vscode.postMessage({ type: 'reveal-audit-item', entryId: entry.id })}
            >
              <strong>{entry.card?.title ?? entry.boardLabel}</strong>
              {entry.card?.description && <p>{entry.card.description.split('\n')[0]}</p>}
              {!!entry.card?.labels.length && (
                <small>{entry.card.labels.map((label) => label.title).join(' / ')}</small>
              )}
              {!!entry.card?.checkboxes.length && (
                <small>
                  Tasks ({entry.card.checkboxes.filter((task) => task.checked).length}/{entry.card.checkboxes.length})
                </small>
              )}
              {entry.card && (entry.card.recurring || entry.card.iteration !== undefined) && (
                <small>Iteration: {entry.card.iteration ?? 0}</small>
              )}
              {entry.card?.recurring && <small>Recurring</small>}
              {entry.card && effectiveDueDate(entry.card) && (
                <small>
                  <DeadlineSummary value={effectiveDueDate(entry.card)?.toISOString()} />
                </small>
              )}
              {entry.card?.storyPoints != null && <small>Story Points: {entry.card.storyPoints}</small>}
              {entry.card?.priority != null && <small>Priority: {entry.card.priority}</small>}
              {entry.card?.difficultyEstimation != null && (
                <small>Difficulty Estimation: {entry.card.difficultyEstimation}</small>
              )}
              {entry.card?.adoWorkItem != null && <small>ADO WorkItem: {entry.card.adoWorkItem}</small>}
              {entry.card?.smItem && <small>SM Item: {entry.card.smItem}</small>}
              {entry.card && !owner && <small>Deleted or unavailable</small>}
            </MiniCard>
          </article>
        );
      })}
    </Container>
    </View>
  );
}
