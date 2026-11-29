import { DragTransitionGuard, useMouseDragRecovery } from '../dragRecovery';
import { crossBoardPreferenceKey, preferenceScopeKey, findPreferenceSessionKey } from '../../preferenceScopes';
import { usePreferenceSessions } from '../navigationStore';
import { useCardContextMenu } from '../components/CardContextMenu';
import { WorkItemQueryControls } from '../components/WorkItemQueryControls';
import { applyQuery, emptyQuery, queryActive } from '../workItemQuery';
import * as React from 'react';
import { Provider } from 'jotai';
import { DragDropContext, Droppable, Draggable, type DropResult } from 'react-beautiful-dnd';
import { styled } from 'styled-components';
import { type Kanban, type Card } from '../models/kanban';
import { useBoardNavigation } from '../navigationStore';
import { createSourceStore, kanbanActions } from '../store';
import { SidebarCard } from '../components/SidebarCard';
import { vscode } from '../../vscode';
import { revealInBoard } from '../revealInBoard';

export type SourceBoard = { id: string; label: string; text: string };
type Entry = { source: SourceBoard; listId: string; card: Card; color?: string };
export const columnKey = (title: string) => title.trim().toLowerCase();
const entryKey = (entry: Entry) => JSON.stringify([entry.source.id, entry.listId, entry.card.id]);
export function joinedColumns(sources: SourceBoard[]) {
  const groups = new Map<string, { key: string; title: string; color?: string; entries: Entry[] }>();
  for (const source of sources) {
    const board = JSON.parse(source.text) as Kanban;
    for (const list of board.lists) {
      const key = columnKey(list.title);
      let group = groups.get(key);
      if (!group) {
        group = { key, title: list.title, color: list.color, entries: [] };
        groups.set(key, group);
      }
      group.entries.push(...list.cards.map((card) => ({ source, listId: list.id, card, color: list.color })));
    }
  }
  return [...groups.values()];
}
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
  background: var(--main-background-color);
  color: var(--text-color);
  > input {
    width: 100%;
    box-sizing: border-box;
    margin-bottom: 8px;
  }
  header {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-bottom: 8px;
  }
  small {
    display: block;
    color: var(--secondary-text-color);
    overflow-wrap: anywhere;
  }
`;
const Column = styled.section<{ $accentColor: string; $isDraggingOver?: boolean }>`
  background-color: var(--list-background-color);
  border-radius: 6px;
  padding: 8px;
  margin-bottom: 10px;
  border-left: 3px solid ${(p) => p.$accentColor};
  box-shadow: ${(p) => (p.$isDraggingOver ? `inset 0 0 0 2px ${p.$accentColor}` : 'none')};
  transition: box-shadow 120ms ease-in-out;
  &:has(> [data-column-drop]) {
    position: relative;
    isolation: isolate;
    &:has([data-dragging='true']) {
      z-index: 100;
    }
    padding: 0 8px 0 11px;
    margin-bottom: 0;
    border-left: 0;
    background: transparent;
    &::before {
      content: '';
      position: absolute;
      inset: 0 0 10px;
      z-index: -1;
      border-radius: 6px;
      border-left: 3px solid ${(p) => p.$accentColor};
      background: var(--list-background-color);
    }
    &::after {
      content: '';
      display: block;
      position: relative;
      z-index: 5;
      height: 10px;
      margin: 8px -8px 0 -11px;
      background: var(--main-background-color);
    }
  }
  > [data-column-drop] {
    position: sticky;
    top: -8px;
    z-index: 4;
    margin: 0 -8px;
    padding: 8px;
    background: var(--list-background-color);
    border-radius: 0 6px 0 0;
    &::before {
      content: '';
      position: absolute;
      left: -3px;
      top: 0;
      width: 6px;
      height: 8px;
      background: ${(p) => p.$accentColor};
      mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 6 8'%3E%3Cpath d='M6 0C2.7 0 0 2.7 0 6V8H3V6C3 3 4.35 1 6 0Z'/%3E%3C/svg%3E") no-repeat center / 100% 100%;
    }
  }
  > [data-preference-menu] > button,
  > [data-column-drop] > [data-preference-menu] > button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    margin-bottom: 6px;
    padding: 0;
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
    font: inherit;
  }
`;
const TitleWrap = styled.span`
  display: flex;
  align-items: center;
  gap: 8px;
`;
const Dot = styled.span<{ $color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: ${(p) => p.$color};
  flex-shrink: 0;
`;
const ColumnTitle = styled.span`
  font-weight: 700;
  color: var(--main-color);
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
`;
const SourceTitle = styled.span`
  font-size: 0.75rem;
  font-weight: 400;
  color: var(--secondary-text-color);
  text-transform: none;
  letter-spacing: normal;
  overflow-wrap: anywhere;
`;
const Count = styled.span`
  color: var(--secondary-text-color);
  margin-left: 6px;
  font-weight: 400;
`;
const Toggle = styled.span`
  color: var(--secondary-text-color);
  user-select: none;
`;

function SourceCard({ entry, flash, workspaceBoardId }: { entry: Entry; flash?: number; workspaceBoardId?: string }) {
  const remove = kanbanActions.useDeleteActiveCard();
  const settings = window.settings as typeof window.settings & {
    sidebarShowLabels?: boolean;
    sidebarShowDueDate?: boolean;
    sidebarShowCheckboxCount?: boolean;
  };
  const target = { targetId: entry.source.id, listId: entry.listId, cardId: entry.card.id, archived: false };
  const edit = () => vscode.postMessage({ type: 'open-source-work-item', ...target });
  return (
    <>
      <SidebarCard
        card={entry.card}
        listId={entry.listId}
        flashToken={flash}
        selected={false}
        accentColor={entry.color ?? 'var(--primary-color)'}
        settings={{
          showDescription: settings?.showDescription ?? true,
          showLabels: settings?.sidebarShowLabels ?? true,
          showDueDate: settings?.sidebarShowDueDate ?? true,
          showCheckboxCount: settings?.sidebarShowCheckboxCount ?? true,
        }}
        onClick={edit}
        onEdit={edit}
        onEditChild={(child, listId) => vscode.postMessage({ type: 'open-source-work-item', targetId: entry.source.id, listId, cardId: child.id, archived: false })}
        onDelete={() => remove(entry.listId, entry.card.id)}
        onMove={() => vscode.postMessage({ type: 'move-source-work-item', ...target })}
        onOpenInNewWindow={
          workspaceBoardId && entry.source.id !== workspaceBoardId
            ? () => vscode.postMessage({ type: 'open-source-window', ...target })
            : undefined
        }
      />
    </>
  );
}
function ScopedCard({
  entry,
  flash,
  store,
  workspaceBoardId,
}: {
  entry: Entry;
  flash?: number;
  store: ReturnType<typeof createSourceStore>;
  workspaceBoardId?: string;
}) {
  return (
    <Provider store={store}>
      <SourceCard entry={entry} flash={flash} workspaceBoardId={workspaceBoardId} />
    </Provider>
  );
}
function PreferenceMenu({
  title,
  scopes,
  children,
  preferenceColumn,
  rootId,
}: {
  title: string;
  preferenceColumn?: string;
  rootId: string;
  scopes: Array<{ boardId: string; listIds: string[] }>;
  children: React.ReactNode;
}) {
  const [{ keys }] = usePreferenceSessions();
  const key = preferenceColumn === undefined ? preferenceScopeKey(scopes) : crossBoardPreferenceKey(rootId, preferenceColumn);
  const hasProgress = !!findPreferenceSessionKey(keys, scopes, preferenceColumn === undefined ? undefined : key);
  const { handlers, contextMenu } = useCardContextMenu({
    title,
    extraActions: [
      { label: hasProgress ? 'Resume User Preference' : 'Start User Preference', onSelect: () => vscode.postMessage({ type: 'user-preference', scopes, ...(preferenceColumn === undefined ? {} : { preferenceColumn }) }) },
      { label: 'Clear User Preference', onSelect: () => vscode.postMessage({ type: 'clear-user-preference', scopes, ...(preferenceColumn === undefined ? {} : { preferenceColumn }) }) },
    ],
  });
  return (
    <div data-preference-menu {...handlers}>
      {children}
      {contextMenu}
    </div>
  );
}
export function CrossBoardColumns() {
  const [{ navigation, loading }] = useBoardNavigation();
  const sources = navigation?.sourceBoards ?? [];
  const columns = React.useMemo(() => joinedColumns(sources), [sources]);
  const stores = React.useMemo(
    () => new Map(sources.map((source) => [source.id, createSourceStore(source.id, source.text)])),
    [sources]
  );
  const [collapsed, setCollapsed] = React.useState<Record<string, boolean>>({});
  const [viewQuery, setViewQuery] = React.useState(emptyQuery);
  const [groupByBoard, setGroupByBoard] = React.useState(true);
  const query = viewQuery.search;
  const viewActive = queryActive(viewQuery);
  const [groupsCollapsed, setGroupsCollapsed] = React.useState<Record<string, boolean>>({});
  const [hoveredColumn, setHoveredColumn] = React.useState<string>();
  const [dragBoard, setDragBoard] = React.useState<string>();
  const dragRecovery = useMouseDragRecovery();
  const [attention, setAttention] = React.useState<{ boardId: string; cardId: string; token: number }>();
  const container = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const reveal = (event: Event) => {
      const detail = (event as CustomEvent<{ boardId: string; cardId: string }>).detail;
      const column = columns.find((column) =>
        column.entries.some((entry) => entry.source.id === detail.boardId && entry.card.id === detail.cardId)
      );
      if (!column) return;
      setGroupsCollapsed((current) => ({ ...current, [JSON.stringify([column.key, detail.boardId])]: false }));
      setViewQuery(emptyQuery());
      setCollapsed((current) => ({ ...current, [column.key]: false }));
      setAttention({ ...detail, token: Date.now() });
    };
    window.addEventListener('code-kanban-reveal-source-card', reveal);
    return () => window.removeEventListener('code-kanban-reveal-source-card', reveal);
  }, [columns]);
  React.useEffect(() => {
    const collapseAll = (event: MessageEvent) => {
      if (event.data?.type !== 'collapse-all-columns') return;
      setCollapsed(Object.fromEntries(columns.map((column) => [column.key, true])));
      setGroupsCollapsed(
        Object.fromEntries(
          columns.flatMap((column) => sources.map((source) => [JSON.stringify([column.key, source.id]), true]))
        )
      );
    };
    window.addEventListener('message', collapseAll);
    return () => window.removeEventListener('message', collapseAll);
  }, [columns, sources]);
  React.useLayoutEffect(() => {
    if (!container.current || !attention) return;
    const target = [...container.current.querySelectorAll<HTMLElement>('[data-source-card]')].find(
      (element) => element.dataset.sourceBoard === attention.boardId && element.dataset.sourceCard === attention.cardId
    );
    if (target) revealInBoard(container.current, target);
  }, [attention, collapsed, groupsCollapsed, query, columns]);
  const dragEnd = (result: DropResult) => {
    dragRecovery.end();
    setDragBoard(undefined);
    setHoveredColumn(undefined);
    if (!result.destination || loading) return;
    const [boardId, listId, cardId] = JSON.parse(result.draggableId) as string[];
    const destination = result.destination;
    const [destinationColumn, destinationBoard] = JSON.parse(destination.droppableId) as string[];
    if (destinationBoard && destinationBoard !== '*' && destinationBoard !== boardId) return;
    const sourceColumn = columns.find((column) => column.entries.some((entry) => entryKey(entry) === result.draggableId));
    if (viewActive && sourceColumn?.key === destinationColumn) return;
    if (result.source.droppableId === destination.droppableId && result.source.index === destination.index) return;
    const flatEntries = columns.find((column) => column.key === destinationColumn)!.entries;
    const index =
      viewActive
        ? flatEntries.filter((entry) => entry.source.id === boardId && entry.card.id !== cardId).length
        : destinationBoard === '*'
        ? flatEntries
            .filter((entry) => entryKey(entry) !== result.draggableId)
            .slice(0, destination.index)
            .filter((entry) => entry.source.id === boardId).length
        : !destinationBoard || groupsCollapsed[destination.droppableId]
          ? columns
              .find((column) => column.key === destinationColumn)!
              .entries.filter((entry) => entry.source.id === boardId && entry.card.id !== cardId).length
          : destination.index;
    vscode.postMessage({
      type: 'move-source-column',
      targetId: boardId,
      listId,
      cardId,
      archived: false,
      column: destinationColumn,
      index,
    });
  };
  return (
    <View aria-label="Cross-Board Column View">
      <WorkItemQueryControls value={viewQuery} onChange={setViewQuery} searchLabel="Search cross-board work items" crossBoardDrag />
      <Container ref={container}>
      <header>
        <strong>Cross-Board Column View</strong>
        <button type="button" disabled={loading} onClick={() => vscode.postMessage({ type: 'refresh-boards' })}>
          Refresh
        </button>
      </header>
      <label style={{ display: 'block', margin: '8px 0' }}>
        <input type="checkbox" checked={groupByBoard} onChange={(event) => setGroupByBoard(event.target.checked)} />
        Group by Board
      </label>
      {!!navigation?.catalogErrors?.length && (
        <p role="status">Some boards could not be loaded: {navigation.catalogErrors.join(', ')}</p>
      )}
      {!columns.length && <p>No boards available.</p>}
      <DragDropContext
        onDragEnd={dragEnd}
        onDragUpdate={(update) =>
          setHoveredColumn(update.destination ? (JSON.parse(update.destination.droppableId) as string[])[0] : undefined)
        }
        onDragStart={(start) => { dragRecovery.start(); setDragBoard((JSON.parse(start.draggableId) as string[])[0]); }}
      >
        {columns.map((column) => {
          const entries = applyQuery(
            column.entries,
            (entry) => ({ card: entry.card, board: entry.source.label, column: column.title }),
            viewQuery
          );
          return (
            <Column
              key={column.key}
              aria-label={`${column.title.trim()} column`}
              $accentColor={column.color ?? 'var(--primary-color)'}
              $isDraggingOver={hoveredColumn === column.key}
            >
              <Droppable
                droppableId={JSON.stringify([column.key, ''])}
                isDropDisabled={
                  loading ||
                  !sources.some(
                    (source) =>
                      source.id === dragBoard &&
                      (JSON.parse(source.text) as Kanban).lists.some((list) => columnKey(list.title) === column.key)
                  )
                }
              >
                {(provided) => (
                  <div data-column-drop ref={provided.innerRef} {...provided.droppableProps}>
                    <PreferenceMenu
                      title={column.title}
                      preferenceColumn={column.key}
                      rootId={navigation?.mode === 'master' ? (navigation.masterBoardId ?? '') : (navigation?.workspaceRootId ?? '')}
                      scopes={sources
                        .map((source) => ({
                          boardId: source.id,
                          listIds: (JSON.parse(source.text) as Kanban).lists
                            .filter((list) => columnKey(list.title) === column.key)
                            .map((list) => list.id),
                        }))
                        .filter((scope) => scope.listIds.length > 0)}
                    >
                      <button
                        type="button"
                        aria-expanded={!collapsed[column.key]}
                        onClick={() => setCollapsed((current) => ({ ...current, [column.key]: !current[column.key] }))}
                      >
                        <TitleWrap>
                          <Dot $color={column.color ?? 'var(--primary-color)'} aria-hidden />
                          <ColumnTitle>
                            {column.title}
                            <Count>({entries.length})</Count>
                          </ColumnTitle>
                        </TitleWrap>
                        <Toggle aria-hidden>{collapsed[column.key] ? '\u25b8' : '\u25be'}</Toggle>
                      </button>
                    </PreferenceMenu>
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
              {!collapsed[column.key] && !groupByBoard && (
                <Droppable
                  droppableId={JSON.stringify([column.key, '*'])}
                  isDropDisabled={
                    loading ||
                    !sources.some(
                      (source) =>
                        source.id === dragBoard &&
                        (JSON.parse(source.text) as Kanban).lists.some((list) => columnKey(list.title) === column.key)
                    )
                  }
                >
                  {(provided) => (
                    <div ref={provided.innerRef} {...provided.droppableProps} style={{ minHeight: 24 }}>
                      {entries.map((entry, index) => (
                        <Draggable
                          key={entryKey(entry)}
                          draggableId={entryKey(entry)}
                          index={index}
                          isDragDisabled={loading}
                        >
                          {(provided, dragSnapshot) => (
                            <DragTransitionGuard provided={provided} snapshot={dragSnapshot}>
                            <div
                              ref={provided.innerRef}
                              data-dragging={dragSnapshot?.isDragging}
                              {...provided.draggableProps}
                              {...provided.dragHandleProps}
                              data-source-board={entry.source.id}
                              data-source-card={entry.card.id}
                            >
                              <ScopedCard
                                entry={entry}
                                workspaceBoardId={navigation?.workspaceBoardId}
                                store={stores.get(entry.source.id)!}
                                flash={
                                  attention?.boardId === entry.source.id && attention.cardId === entry.card.id
                                    ? attention.token
                                    : undefined
                                }
                              />
                            </div>
                            </DragTransitionGuard>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              )}
              {!collapsed[column.key] &&
                groupByBoard &&
                sources
                  .filter((source) => entries.some((entry) => entry.source.id === source.id))
                  .map((source) => {
                    const groupKey = JSON.stringify([column.key, source.id]);
                    const groupEntries = entries.filter((entry) => entry.source.id === source.id);
                    return (
                      <Droppable
                        key={groupKey}
                        droppableId={groupKey}
                        isDropDisabled={loading || (!!dragBoard && dragBoard !== source.id)}
                      >
                        {(provided, snapshot) => (
                          <Column
                            $accentColor={column.color ?? 'var(--primary-color)'}
                            ref={provided.innerRef}
                            {...provided.droppableProps}
                            $isDraggingOver={snapshot.isDraggingOver}
                            aria-label={`${source.label} in ${column.title.trim()}`}
                          >
                            <PreferenceMenu
                              title={source.label}
                              rootId=""
                              scopes={[
                                {
                                  boardId: source.id,
                                  listIds: (JSON.parse(source.text) as Kanban).lists
                                    .filter((list) => columnKey(list.title) === column.key)
                                    .map((list) => list.id),
                                },
                              ]}
                            >
                              <button
                                type="button"
                                aria-expanded={!groupsCollapsed[groupKey]}
                                onClick={() =>
                                  setGroupsCollapsed((current) => ({ ...current, [groupKey]: !current[groupKey] }))
                                }
                              >
                                <TitleWrap>
                                  <Dot $color={column.color ?? 'var(--primary-color)'} aria-hidden />
                                  <SourceTitle>
                                    {source.label}
                                    <Count>({groupEntries.length})</Count>
                                  </SourceTitle>
                                </TitleWrap>
                                <Toggle aria-hidden>{groupsCollapsed[groupKey] ? '\u25b8' : '\u25be'}</Toggle>
                              </button>
                            </PreferenceMenu>
                            <div
                              style={{
                                minHeight: groupsCollapsed[groupKey] ? (snapshot.isDraggingOver ? 40 : 6) : 24,
                                background:
                                  groupsCollapsed[groupKey] && snapshot.isDraggingOver
                                    ? 'rgba(127,127,127,0.08)'
                                    : 'transparent',
                                borderRadius: 4,
                              }}
                            >
                              {!groupsCollapsed[groupKey] &&
                                groupEntries.map((entry, index) => (
                                  <Draggable
                                    key={entryKey(entry)}
                                    draggableId={entryKey(entry)}
                                    index={index}
                                    isDragDisabled={loading}
                                  >
                                    {(provided, dragSnapshot) => (
                                      <DragTransitionGuard provided={provided} snapshot={dragSnapshot}>
                                      <div
                                        ref={provided.innerRef}
                                        data-dragging={dragSnapshot?.isDragging}
                                        {...provided.draggableProps}
                                        {...provided.dragHandleProps}
                                        data-source-board={entry.source.id}
                                        data-source-card={entry.card.id}
                                      >
                                        <ScopedCard
                                          entry={entry}
                                          workspaceBoardId={navigation?.workspaceBoardId}
                                          store={stores.get(entry.source.id)!}
                                          flash={
                                            attention?.boardId === entry.source.id && attention.cardId === entry.card.id
                                              ? attention.token
                                              : undefined
                                          }
                                        />
                                      </div>
                                      </DragTransitionGuard>
                                    )}
                                  </Draggable>
                                ))}
                              {provided.placeholder}
                            </div>
                          </Column>
                        )}
                      </Droppable>
                    );
                  })}
            </Column>
          );
        })}
      </DragDropContext>
      </Container>
    </View>
  );
}
