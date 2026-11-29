import { CloudControls,useCloudInfo } from '../components/CloudControls';
import { WorkItemQueryControls } from '../components/WorkItemQueryControls';
import { applyQuery, emptyQuery, queryActive, queryFiltersActive } from '../workItemQuery';
import * as React from 'react';
import { DragDropContext, Droppable, Draggable, type DropResult } from 'react-beautiful-dnd';
import { ScrollContainer } from 'react-indiana-drag-scroll';
import { styled } from 'styled-components';
import { Header } from '../components/Header';
import { List, matchingListCards } from '../components/List';
import { AddItem } from '../components/shared/AddItem';
import { type Kanban as KanbanModel } from '../models/kanban';
import { selectors, kanbanActions, actions } from '../store';
import { uuid } from '../utils';

const Container = styled.div`
  width: 100%;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background-color: var(--main-background-color);
`;

const Contents = styled.div`
  width: 100%;
  flex: 1;
  min-height: 0;
  display: flex;
  background-color: transparent;
  overflow-x: auto;
  align-items: flex-start;
  align-content: flex-start;
`;

const Board = () => {
  const [cloudInfo]=useCloudInfo();
  const [viewQuery, setViewQuery] = React.useState(emptyQuery);
  const kanban = selectors.useKanban();
  const lists = selectors.useLists();
  const title = selectors.useTitle();
  const filterText = selectors.useFilterText();
  const filterLabels = selectors.useFilterLabels();
  const filtering = queryFiltersActive(viewQuery) || !!filterText.trim() || filterLabels.size > 0;
  const setAddCard = actions.useSetAddingCard();
  const moveList = kanbanActions.useMoveList();
  const moveCard = kanbanActions.useMoveCard();
  const moveCardAcrossList = kanbanActions.useMoveCardAcrossList();
  const addList = kanbanActions.useAddList();
  const menuClose = actions.useMenuClose();
  const [showAddListInput, setShowAddListInput] = React.useState(false);
  const setFilter = actions.useSetFilter();
  React.useEffect(() => {
    const revealParent = (event: Event) => {
      const cardId = (event as CustomEvent<string>).detail;
      setFilter('', new Set());
      setViewQuery(emptyQuery());
      requestAnimationFrame(() => {
        const target = [...document.querySelectorAll<HTMLElement>('[data-story-id]')].find(
          (element) => element.dataset.storyId === cardId
        );
        target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        target?.focus();
      });
    };
    window.addEventListener('code-kanban-reveal-parent', revealParent);
    return () => window.removeEventListener('code-kanban-reveal-parent', revealParent);
  }, []);
  const list = React.useMemo(
    () =>
      lists
        .filter(
          (l) =>
            !filtering ||
            applyQuery(
              matchingListCards(l.cards, filterText, filterLabels),
              (card) => ({ card, board: title, column: l.title }),
              viewQuery
            ).length > 0
        )
        .map((l, index) => (
          <Draggable key={l.id} draggableId={l.id} index={index} isDragDisabled={filtering}>
            {(provided) => (
              <div className="list" ref={provided.innerRef} {...provided.draggableProps} {...provided.dragHandleProps}>
                <List kanban={kanban} list={l} viewQuery={viewQuery} boardTitle={title} />
              </div>
            )}
          </Draggable>
        )),
    [lists, kanban, viewQuery, title, filterText, filterLabels, filtering]
  );
  const onDragEnd = React.useCallback(
    (result: DropResult) => {
      if (cloudInfo?.readonly || !result.destination || !kanban || filtering || (result.type === 'cards' && queryActive(viewQuery))) {
        return;
      }

      switch (result.type) {
        case 'lists': {
          moveList(result.source.index, result.destination.index);
          break;
        }

        case 'cards': {
          if (result.source.droppableId === result.destination.droppableId) {
            moveCard(result.source.droppableId, result.source.index, result.destination.index);
            break;
          } else {
            moveCardAcrossList(
              result.source.droppableId,
              result.source.index,
              result.destination.droppableId,
              result.destination.index
            );
            break;
          }
        }

        default: {
          throw new Error('invalid type');
        }
      }
    },
    [kanban, viewQuery, filtering]
  );

  return kanban ? (
    <Container
      onClick={() => {
        setAddCard(undefined);
        setShowAddListInput(false);
        menuClose();
      }}
      onDoubleClick={() => {
        setShowAddListInput(true);
      }}
      onKeyDown={(e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Escape') {
          setAddCard(undefined);
          setShowAddListInput(false);
          menuClose();
        }
      }}
    >
      <CloudControls />
      <WorkItemQueryControls
        value={viewQuery}
        onChange={setViewQuery}
        searchLabel="Search board work items"
        onClear={() => setFilter('', new Set())}
      />
      <Header title={title ?? 'untitled'} />
      <DragDropContext onDragEnd={onDragEnd}>
        <Droppable droppableId="list" direction="horizontal" type="lists">
          {(provided) => (
            <Contents {...provided.droppableProps} ref={provided.innerRef}>
              <ScrollContainer
                mouseScroll={{ ignoreElements: '.list' }}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  backgroundColor: 'transparent',
                  overflowX: 'auto',
                  alignItems: 'flex-start',
                  alignContent: 'flex-start',
                }}
              >
                {list}
                {provided.placeholder}
                <div style={{ margin: '8px' }}>
                  <AddItem
                    showInput={showAddListInput}
                    addText="Add List"
                    placeholder="Enter list title"
                    type="primary"
                    onEnter={(title) => {
                      addList({
                        id: uuid(),
                        title,
                        cards: [],
                      });
                    }}
                  />
                </div>
              </ScrollContainer>
            </Contents>
          )}
        </Droppable>
      </DragDropContext>
    </Container>
  ) : (
    <></>
  );
};

export { Board };
