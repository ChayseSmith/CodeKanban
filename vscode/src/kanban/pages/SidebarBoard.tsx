import { CloudControls,useCloudInfo } from '../components/CloudControls';
import { applyPendingCardUpdates, queueTaskUpdate } from '../taskUpdates';
import { useMouseDragRecovery } from '../dragRecovery';
import { WorkItemQueryControls } from '../components/WorkItemQueryControls';
import { applyQuery, emptyQuery, queryActive, queryFiltersActive } from '../workItemQuery';
import { AddColumn } from '../components/CreateColumn';
import { AuditHistory } from './AuditHistory';
import { CrossBoardColumns } from './CrossBoardColumns';
import { TaskContextMenu } from '../components/TaskContextMenu';
import { CatalogHierarchy, CatalogTasks } from '../components/CatalogHierarchy';
import * as React from 'react';
import { TasklessWorkItems } from './TasklessWorkItems';
import { revealInBoard } from '../revealInBoard';
import { DragDropContext, type DropResult } from 'react-beautiful-dnd';
import { useLocation, useNavigate } from 'react-router-dom';
import { SidebarList } from '../components/SidebarList';
import { selectors, kanbanActions } from '../store';
import { vscode } from '../../vscode';
import { uuid } from '../utils';
import { BoardNavigator } from '../components/BoardNavigator';
import { useBoardAttention, useSidebarSections, useBoardNavigation } from '../navigationStore';
import { groupedTasks, searchWorkItems, workItemKey, indexWorkItems, type WorkItem } from '../../boardCatalog';
import { styled } from 'styled-components';

const Header = styled.button<{ $flash?: boolean }>`
  width: 100%;
  text-align: left;
  padding: 9px;
  margin-top: 8px;
  border: 0;
  cursor: pointer;
  color: var(--text-color);
  background: var(--secondary-background-color);
  animation: ${({ $flash }) => ($flash ? 'board-flash 350ms ease-out' : 'none')};
  @keyframes board-flash {
    from {
      background: var(--vscode-list-focusHighlightForeground, #6688aa);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    animation-duration: 1ms;
  }
`;
const View = styled.div`
  height: 100vh;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--main-background-color);
`;
const Container = styled.div`
  padding: 8px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  box-sizing: border-box;
  background: var(--main-background-color);
  .catalog button {
    color: var(--text-color);
    background: transparent;
    border: 0;
    text-align: left;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  small {
    display: block;
    color: var(--secondary-text-color);
  }
  ul {
    list-style: none;
    padding: 4px;
    margin: 0;
  }
  [data-board-flash='true'] {
    outline: 1px solid var(--vscode-focusBorder, #409eff);
  }
  li {
    margin: 5px 0;
  }
`;

export const SidebarBoard = () => {
  const section = (window as unknown as { codeKanbanSection?: string }).codeKanbanSection;
  if (section === 'audit') return <AuditHistory />;
  if (section === 'cross-board') return <CrossBoardColumns />;
  return section === 'taskless' ? <TasklessWorkItems /> : <BoardAndTasks />;
};

const BoardAndTasks = () => {
  const [cloudInfo]=useCloudInfo();
  const section = (window as unknown as { codeKanbanSection?: 'board' | 'tasks' }).codeKanbanSection;

  const scrollContainer = React.useRef<HTMLDivElement>(null);
  const dragRecovery = useMouseDragRecovery();
  const location = useLocation();
  const navigate = useNavigate();
  const kanban = selectors.useKanban();
  const lists = selectors.useLists();
  const moveCard = kanbanActions.useMoveCard();
  const moveAcross = kanbanActions.useMoveCardAcrossList();
  const addCards = kanbanActions.useAddCards();
  const deleteCard = kanbanActions.useDeleteActiveCard();
  const [{ navigation, loading }, setNavigation] = useBoardNavigation();
  const [sections, setSections] = useSidebarSections();
  const [attention, setAttention] = useBoardAttention();
  React.useEffect(() => {
    if (!attention) return;
    const timer = setTimeout(
      () => setAttention((current) => (current?.token === attention.token ? undefined : current)),
      650
    );
    return () => clearTimeout(timer);
  }, [attention?.token]);
  const [query, setQuery] = React.useState('');
  const [boardQuery, setBoardQuery] = React.useState(emptyQuery);
  const boardViewActive = queryActive(boardQuery);
  const [collapsed, setCollapsed] = React.useState<Record<string, boolean>>({});
  const [selected, setSelected] = React.useState<string>();
  const [flash, setFlash] = React.useState(false);
  const previous = React.useRef(navigation?.boardId);
  React.useEffect(() => {
    setCollapsed(navigation?.collapsedLists ?? {});
    setSelected(undefined);
    const changed = Boolean(previous.current && previous.current !== navigation?.boardId);
    previous.current = navigation?.boardId;
    setFlash(changed);
    if (changed) {
      const timer = setTimeout(() => setFlash(false), 350);
      return () => clearTimeout(timer);
    }
  }, [navigation?.boardId]);
  React.useEffect(() => {
    if (!attention?.reveal || section === 'tasks') return;
    setBoardQuery(emptyQuery());
    setCollapsed((current) => ({ ...current, [attention.listId]: false }));
    setSections((current) => ({ ...current, board: false }));
  }, [attention?.token]);
  React.useLayoutEffect(() => {
    const container = scrollContainer.current;
    if (!container || !attention || section === 'tasks' || (!section && sections.board)) return;
    const column = [...container.querySelectorAll<HTMLElement>('[data-column-id]')].find(
      (element) => element.dataset.columnId === attention.listId
    );
    if (!column) return;
    const story = [...column.querySelectorAll<HTMLElement>('[data-story-id]')].find(
      (element) => element.dataset.storyId === attention.cardId
    );
    const target = story ?? column.querySelector<HTMLElement>('[data-column-header]') ?? column;
    revealInBoard(container, target);
  }, [attention?.token, navigation?.boardId, collapsed, lists, sections.board, section, boardQuery]);
  React.useEffect(() => {
    const revealParent = (event: Event) => {
      const cardId = (event as CustomEvent<string>).detail;
      setBoardQuery(emptyQuery());
      const list = lists.find((list) => list.cards.some((card) => card.id === cardId));
      if (!list) return;
      const next = { ...collapsed, [list.id]: false };
      setCollapsed(next);
      vscode.postMessage({ type: 'set-collapse-state', collapsedLists: next });
      const expanded = { ...sections, board: false };
      setSections(expanded);
      vscode.postMessage({ type: 'set-section-state', sections: expanded });
      setAttention({ listId: list.id, cardId, token: Date.now() });
    };
    window.addEventListener('code-kanban-reveal-parent', revealParent);
    return () => window.removeEventListener('code-kanban-reveal-parent', revealParent);
  }, [lists, collapsed, sections]);
  React.useEffect(() => {
    const collapseAll = (event: MessageEvent) => {
      if (event.data?.type !== 'collapse-all-columns' || section === 'tasks') return;
      const next = Object.fromEntries(lists.map((list) => [list.id, true]));
      setCollapsed(next);
      vscode.postMessage({ type: 'set-collapse-state', collapsedLists: next });
    };
    window.addEventListener('message', collapseAll);
    return () => window.removeEventListener('message', collapseAll);
  }, [lists, section]);
  const blocked = loading || Boolean(navigation?.error) || !!cloudInfo?.readonly;
  const board = navigation?.boards.find((entry) => entry.id === navigation.boardId);
  const catalog =
    navigation?.catalog ?? (kanban ? indexWorkItems(navigation?.boardId ?? '', 'Current board', kanban) : []);
  const matches = searchWorkItems(catalog, query);
  const tasks = groupedTasks(matches);
  const toggleSection = (section: 'board' | 'tasks') => {
    const next = { ...sections, [section]: !sections[section] };
    setSections(next);
    vscode.postMessage({ type: 'set-section-state', sections: next });
  };
  const action = (item: WorkItem, extra: Record<string, unknown> = {}) => {
    setNavigation({ navigation, loading: true });
    vscode.postMessage({
      type: 'open-work-item',
      targetId: item.boardId,
      listId: item.listId,
      cardId: item.card.id,
      archived: item.archived,
      ...extra,
    });
  };
  const onDragEnd = (result: DropResult) => {
    dragRecovery.end();
    if (!result.destination || blocked || boardViewActive || result.type !== 'cards') return;
    if (result.source.droppableId === result.destination.droppableId)
      moveCard(result.source.droppableId, result.source.index, result.destination.index);
    else
      moveAcross(
        result.source.droppableId,
        result.source.index,
        result.destination.droppableId,
        result.destination.index
      );
  };
  const settings = window.settings as typeof window.settings & {
    sidebarShowLabels?: boolean;
    sidebarShowDueDate?: boolean;
    sidebarShowCheckboxCount?: boolean;
  };
  return (
    <View>
      {section!=='tasks'&&<CloudControls />}
      {section !== 'tasks' && (
        <WorkItemQueryControls value={boardQuery} onChange={setBoardQuery} searchLabel="Search board work items" />
      )}
    <Container ref={scrollContainer} data-board-scroll-container={section !== 'tasks' ? true : undefined}>
      {section !== 'tasks' && (
        <>
          {window.settings?.extensionVersion && (
            <small aria-label="Code Kanban version" style={{ padding: '2px 0 8px' }}>
              Code Kanban v{window.settings.extensionVersion}
            </small>
          )}
          <BoardNavigator />
        </>
      )}
      {section !== 'board' && (
        <div className="catalog">
          <input
            type="search"
            aria-label="Search cached boards"
            placeholder="Search all cached boards"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            style={{ width: '100%', boxSizing: 'border-box', padding: 6, margin: '8px 0' }}
          />
          <small>{navigation?.catalogBoardCount ?? (kanban ? 1 : 0)} cached boards</small>
          {!!navigation?.catalogErrors?.length && (
            <small role="status">Could not read: {navigation.catalogErrors.join(', ')}</small>
          )}
          {query.trim() && (
            <div aria-label="Search results">
              <small>{matches.length} matching work items</small>
              <ul>
                {matches.map((item) => (
                  <li key={workItemKey(item)}>
                    <button disabled={loading} onClick={() => action(item)}>
                      {item.card.title}
                      <small>
                        {item.boardLabel} / {item.listTitle}
                        {item.archived ? ' / Archived' : ''}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {!section && (
        <Header
          key={navigation?.boardId}
          $flash={flash}
          data-flash={flash}
          aria-expanded={!sections.board}
          aria-controls="board-section"
          onClick={() => toggleSection('board')}
        >
          {sections.board ? '+' : '-'} Board
        </Header>
      )}
      {section !== 'tasks' && (
        <div id="board-section" hidden={!section && sections.board} data-board-flash={flash}>
          {!lists.length ? (
            <div>
              <p>
                {navigation?.error
                  ? 'Choose another board or open this file to fix it.'
                  : board?.exists
                    ? 'This board has no lists.'
                    : 'No kanban yet.'}
              </p>
              {(board?.exists || navigation?.mode !== 'workspace') && (
                <button
                  disabled={loading || (navigation !== undefined && !navigation.boardId)}
                  onClick={() =>
                    vscode.postMessage({ type: board?.exists ? 'open-board-editor' : 'create-todo-kanban' })
                  }
                >
                  {board?.exists ? 'Open board file' : 'Create board'}
                </button>
              )}
            </div>
          ) : (
            <fieldset
              key={navigation?.boardId ?? 'workspace'}
              disabled={blocked}
              style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
              onClickCapture={(event) => {
                if (blocked) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
            >
              <DragDropContext onDragStart={dragRecovery.start} onDragEnd={onDragEnd}>
                {lists
                  .map((list) => ({
                    list,
                    cards: applyQuery(
                      list.cards,
                      (card) => ({
                        card,
                        board: board?.relativePath ?? navigation?.rootLabel ?? 'Current board',
                        column: list.title,
                      }),
                      boardQuery
                    ),
                  }))
                  .filter(({ cards }) => !queryFiltersActive(boardQuery) || cards.length > 0)
                  .map(({ list, cards }) => (
                    <SidebarList
                      key={list.id}
                      list={list}
                      displayCards={cards}
                      dragDisabled={boardViewActive}
                      collapsed={Boolean(collapsed[list.id])}
                      onToggleCollapse={() => {
                        const next = { ...collapsed, [list.id]: !collapsed[list.id] };
                        setCollapsed(next);
                        vscode.postMessage({ type: 'set-collapse-state', collapsedLists: next });
                      }}
                      cardSettings={{
                        showDescription: settings?.showDescription ?? true,
                        showLabels: settings?.sidebarShowLabels ?? true,
                        showDueDate: settings?.sidebarShowDueDate ?? true,
                        showCheckboxCount: settings?.sidebarShowCheckboxCount ?? true,
                      }}
                      flashCardId={attention?.listId === list.id ? attention.cardId : undefined}
                      flashToken={attention?.listId === list.id ? attention.token : undefined}
                      selectedCardId={selected}
                      onSelectCard={setSelected}
                      onEditCard={(card) => {
                        setSelected(card.id);
                        navigate(`/list/${encodeURIComponent(lists.find((owner) => owner.cards.some((item) => item.id === card.id))?.id ?? list.id)}/card/${encodeURIComponent(card.id)}`, {
                          state: { backgroundLocation: location },
                        });
                      }}
                      onDeleteCard={(card) => {
                        deleteCard(list.id, card.id);
                        setSelected(undefined);
                      }}
                      onAddCard={(title) =>
                        addCards(list, [
                          {
                            id: uuid(),
                            listId: list.id,
                            title,
                            description: '',
                            dueDate: undefined,
                            labels: [],
                            checkboxes: [],
                            comments: [],
                          },
                        ])
                      }
                    />
                  ))}
              </DragDropContext>
            </fieldset>
          )}
          {(!navigation || board?.exists) && !navigation?.error && (
            <AddColumn key={`add-column:${navigation?.boardId ?? 'workspace'}`} disabled={blocked} />
          )}
        </div>
      )}
      {!section && (
        <Header aria-expanded={!sections.tasks} aria-controls="tasks-section" onClick={() => toggleSection('tasks')}>
          {sections.tasks ? '+' : '-'} Tasks
        </Header>
      )}
      {section !== 'board' && (
        <div className="catalog" id="tasks-section" hidden={!section && sections.tasks}>
          {!tasks.length && <p>{query.trim() ? 'No matching tasks.' : 'No tasks in cached boards.'}</p>}
          <CatalogHierarchy items={tasks.map(({ item }) => item)}>
            {(item) => {
              const itemTasks = tasks.find((group) => workItemKey(group.item) === workItemKey(item))!.tasks;
              return (
                <div key={workItemKey(item)}>
                  <strong>{item.card.title}</strong>
                  <small>
                    {item.boardLabel} / {item.listTitle}
                    {item.archived ? ' / Archived (read-only)' : ''}
                  </small>
                  <CatalogTasks item={item}>
                    <ul>
                      {itemTasks.map((task) => (
                        <li key={task.id} style={{ display: 'flex', alignItems: 'start' }}>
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
                            <input
                              type="checkbox"
                              aria-label={`Complete ${task.title}`}
                              checked={task.checked}
                              disabled={loading || item.archived}
                              onChange={(event) => {
                                queueTaskUpdate(item.boardId, item.listId, item.card.id, task.id, { checked: event.target.checked });
                                if (navigation) setNavigation({ navigation: {
                                  ...navigation,
                                  catalog: navigation.catalog?.map((entry) => ({ ...entry, card: applyPendingCardUpdates(entry.boardId, entry.card) })),
                                }, loading: false });
                              }}
                            />
                            <button
                              disabled={loading}
                              onClick={() => action(item, { navigateOnly: true })}
                              style={{ textDecoration: task.checked ? 'line-through' : undefined }}
                            >
                              {task.title}
                            </button>
                          </TaskContextMenu>
                        </li>
                      ))}
                    </ul>
                  </CatalogTasks>
                </div>
              );
            }}
          </CatalogHierarchy>
        </div>
      )}
    </Container>
    </View>
  );
};
