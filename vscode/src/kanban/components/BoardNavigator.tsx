import { preferenceScopeKey } from '../../preferenceScopes';
import { usePreferenceSessions } from '../navigationStore';
import { useCardContextMenu } from './CardContextMenu';
import * as React from 'react';
import { MdRefresh, MdSettings } from 'react-icons/md';
import { styled } from 'styled-components';
import { buildBoardBreadcrumbs } from '../../boardNavigation';
import { vscode } from '../../vscode';
import { useBoardNavigation } from '../navigationStore';

const Container = styled.nav`
  padding: 6px 0 10px;
  margin-bottom: 8px;
  background: var(--main-background-color);
  border-bottom: 1px solid var(--form-border-color);
  button,
  select {
    color: var(--text-color);
    background: var(--card-background-color);
    border: 1px solid var(--form-border-color);
    border-radius: 4px;
    padding: 5px 7px;
    cursor: pointer;
    max-width: 100%;
    font-size: 0.75rem;
  }
  button[aria-pressed='true'],
  button[aria-current='page'] {
    border-color: var(--primary-color);
    font-weight: 700;
  }
  button:focus-visible,
  select:focus-visible {
    outline: 1px solid var(--vscode-focusBorder, var(--primary-color));
  }
  button:disabled,
  select:disabled {
    opacity: 0.6;
    cursor: wait;
  }
`;
const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  & + & {
    margin-top: 6px;
  }
`;
const Crumb = styled.span`
  display: inline-flex;
  position: relative;
  max-width: 100%;
  align-items: center;
  button {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  select {
    width: 28px;
    padding-left: 2px;
  }
`;
const BoardChoices = styled.div`
  position: absolute;
  z-index: 5;
  top: 100%;
  left: 0;
  min-width: 190px;
  max-width: min(360px, 90vw);
  max-height: 50vh;
  overflow: auto;
  padding: 4px;
  background: var(--card-background-color);
  border: 1px solid var(--form-border-color);
  border-radius: 4px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  button {
    display: block;
    width: 100%;
    border: 0;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  button:hover, button:focus-visible { background: var(--selected-color); }
`;
const Status = styled.div`
  color: var(--secondary-text-color);
  font-size: 0.75rem;
  margin-top: 6px;
  overflow-wrap: anywhere;
`;

const Counts = styled.small`
  display: block;
  margin-top: 3px;
  font-weight: 400;
  color: var(--secondary-text-color);
`;

function BoardJsonButton({
  boardId,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { boardId?: string }) {
  const [{ keys }] = usePreferenceSessions();
  const { handlers, contextMenu } = useCardContextMenu({
    title: 'board',
    enabled: !!boardId && !props.disabled,
    extraActions: [
      { label: boardId && keys.includes(preferenceScopeKey([{ boardId }])) ? 'Resume User Preference' : 'Start User Preference', onSelect: () => vscode.postMessage({ type: 'user-preference', boardId }) },
      {
        label: 'Clear User Preference',
        onSelect: () => vscode.postMessage({ type: 'clear-user-preference', boardId }),
      },
      {
        label: 'Reset to default',
        onSelect: () => vscode.postMessage({ type: 'reset-board-default', targetId: boardId }),
      },
      {
        label: 'Apply to default',
        onSelect: () => vscode.postMessage({ type: 'apply-board-default', targetId: boardId }),
      },
      { label: 'Open JSON', onSelect: () => vscode.postMessage({ type: 'open-board-json', targetId: boardId }) },
    ],
  });
  return (
    <>
      <button {...props} {...handlers}>
        {children}
      </button>
      {contextMenu}
    </>
  );
}
export const BoardNavigator = () => {
  const [{ navigation, loading }, setNavigation] = useBoardNavigation();
  const [openCrumb, setOpenCrumb] = React.useState<number>();
  const navigator = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (openCrumb === undefined) return;
    const dismiss = (event: MouseEvent) => {
      if (!navigator.current?.contains(event.target as Node)) setOpenCrumb(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenCrumb(undefined);
    };
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [openCrumb]);
  const send = (message: { type: string; [key: string]: unknown }) => {
    setNavigation((state) => ({ ...state, loading: true }));
    vscode.postMessage(message);
  };
  const mode = navigation?.mode ?? 'workspace';
  const crumbs = navigation?.mode === 'workspace' ? buildBoardBreadcrumbs(navigation) : [];
  const counts = (id: string | undefined) => {
    const values = id ? navigation?.columnCounts?.[id] : undefined;
    if (!values) return null;
    const colors = id ? navigation?.columnColors?.[id] : undefined;
    return (
      <Counts>
        {values.length
          ? values.map((value, index) => (
              <React.Fragment key={index}>
                {index > 0 && '/'}
                <span style={{ color: colors?.[index] ?? 'var(--primary-color)' }}>{value}</span>
              </React.Fragment>
            ))
          : '0'}
        {' of '}
        {values.reduce((sum, value) => sum + value, 0)}
      </Counts>
    );
  };
  return (
    <Container ref={navigator} aria-label="Kanban board navigation" aria-busy={loading}>
      <Row>
        <BoardJsonButton
          boardId={navigation?.workspaceBoardId}
          type="button"
          aria-label="View Workspace board"
          aria-pressed={mode === 'workspace'}
          disabled={loading}
          onClick={() => {
            send({ type: 'switch-board-mode', mode: 'workspace' });
          }}
        >
          Workspace
          {counts(navigation?.workspaceBoardId)}
        </BoardJsonButton>
        <BoardJsonButton
          boardId={navigation?.masterBoardId}
          type="button"
          aria-label="View Master board"
          aria-pressed={mode === 'master'}
          disabled={loading}
          onClick={() => {
            send({ type: 'switch-board-mode', mode: 'master' });
          }}
        >
          Master
          {counts(navigation?.masterBoardId)}
        </BoardJsonButton>
        <button
          type="button"
          aria-label="Configure master board"
          title="Choose the master .kanban file"
          disabled={loading}
          onClick={() => {
            send({ type: 'configure-master-board' });
          }}
        >
          <MdSettings aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Refresh board search"
          title={mode === 'master' ? 'Reload the master board' : 'Search again for .kanban files'}
          disabled={loading}
          onClick={() => {
            send({ type: 'refresh-boards' });
          }}
        >
          <MdRefresh aria-hidden />
        </button>
      </Row>
      {mode === 'workspace' && navigation && navigation.workspaceRoots.length > 1 && (
        <Row>
          <select
            aria-label="Workspace folder"
            value={navigation.workspaceRootId}
            disabled={loading}
            onChange={(event) => {
              send({ type: 'switch-workspace-root', rootId: event.target.value });
            }}
          >
            {navigation.workspaceRoots.map((root) => (
              <option key={root.id} value={root.id}>
                {root.label}
              </option>
            ))}
          </select>
        </Row>
      )}
      {crumbs.length > 0 && (
        <Row>
          {crumbs.map((crumb, index) => (
            <React.Fragment key={`${crumb.boardId}-${index}`}>
              {index > 0 && <span aria-hidden="true">›</span>}
              <Crumb>
                <BoardJsonButton
                  boardId={crumb.boardId}
                  type="button"
                  disabled={loading || !crumb.boardId}
                  title={crumb.boardId || crumb.label}
                  aria-current={crumb.boardId === navigation?.boardId ? 'page' : undefined}
                  aria-haspopup="menu"
                  aria-expanded={openCrumb === index}
                  onClick={() => setOpenCrumb(openCrumb === index ? undefined : index)}
                >
                  {crumb.label}
                  {counts(crumb.boardId)}
                </BoardJsonButton>
                {openCrumb === index && (
                  <BoardChoices role="menu" aria-label={`Boards under ${crumb.label}`}>
                    {(crumb.choices.length ? crumb.choices : (navigation?.boards ?? []).filter((board) => board.id === crumb.boardId)).map((board) => (
                      <button
                        key={board.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenCrumb(undefined);
                          send({ type: 'select-board', targetId: board.id });
                        }}
                      >
                        {board.relativePath}{board.exists ? '' : ' (not created)'}
                      </button>
                    ))}
                  </BoardChoices>
                )}
              </Crumb>
            </React.Fragment>
          ))}
        </Row>
      )}
      {loading && <Status role="status">Loading boards…</Status>}
      {navigation?.error && <Status role="alert">{navigation.error}</Status>}
      {navigation?.warning && <Status role="status">{navigation.warning}</Status>}
    </Container>
  );
};
