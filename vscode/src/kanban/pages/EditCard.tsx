import { useCloudInfo } from '../components/CloudControls';
import { WorkItemBookmarks } from '../components/WorkItemBookmarks';
import { effectiveDueDate } from '../dueDate';
import { RecurrenceField } from '../components/RecurrenceField';
import { DeadlineField } from '../components/DeadlineField';
import { WorkItemHistory } from '../components/WorkItemHistory';
import { WorkItemChildren } from '../components/WorkItemChildren';
import { ParentField } from '../components/WorkItemParent';
import { WorkItemFields, WorkItemRelationalFields } from '../components/WorkItemFields';
import * as React from 'react';
import { Reminders } from '../components/Reminders';
import { DragDropContext, Draggable, Droppable, type DropResult } from 'react-beautiful-dnd';
import {
  MdClose,
  MdSubtitles,
  MdOutlineDescription,
  MdCheck,
  MdEdit,
  MdOutlineDeleteOutline,
  MdRestore,
  MdContentCopy,
  MdOutlineArchive,
} from 'react-icons/md';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { styled } from 'styled-components';
import { vscode } from '../../vscode';
import { Comment } from '../components/Comment';
import { LabelList } from '../components/Label/List';
import { Task } from '../components/Task';
import { AddComment } from '../components/shared/AddComment';
import { AddItem } from '../components/shared/AddItem';
import { Button } from '../components/shared/Button';
import { Description } from '../components/shared/Description';
import { ProgressBar } from '../components/shared/ProgressBar';
import { TextBaseBold } from '../components/shared/Text';
import { Title, type TitleHandle } from '../components/shared/Title';
import { type Comment as CommentModel } from '../models/kanban';
import { selectors, actions, kanbanActions } from '../store';
import { uuid } from '../utils';

declare global {
  interface Window {
    settings: {
      extensionVersion?: string;
      adoUrl?: string;
      reminderSnoozeMinutes?: number;
      showDescription: boolean;
      showTaskList: boolean;
    };
  }
}

const Overlay = styled.div`
  width: 100%;
  height: 100vh;
  position: fixed;
  display: flex;
  flex-direction: column;
  background-color: rgba(0, 0, 0, 0.4);
  top: 0;
  left: 0;
  z-index: 100;
`;

const Container = styled.div`
  position: absolute;
  width: calc(100% - 16px);
  max-height: calc(100vh - 32px);
  max-width: 748px;
  display: flex;
  flex-direction: column;
  background-color: var(--primary-background-color);
  border-radius: var(--border-radius);
  overflow-x: hidden;
  overflow-y: auto;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 100;
`;

const Line = styled.div`
  display: flex;
  justify-content: center;
  flex-direction: column;
  padding: 12px 18px;
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  color: var(--text-color);
`;

const CardTitleHead = styled(Head)`
  gap: 4px;
  /* Reserve room on the right for the close (X) button so the title
     never bumps into it. */
  padding-right: 32px;
  .editable-hint {
    background: transparent;
    border: none;
    padding: 0 4px;
    margin-left: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--secondary-text-color);
    font-size: 1.1rem;
    cursor: pointer;
    flex-shrink: 0;
    opacity: 0;
    transition:
      opacity 120ms ease-in-out,
      color 120ms ease-in-out;
  }
  .editable-hint:hover {
    color: var(--primary-color);
  }
  &:hover .editable-hint {
    opacity: 1;
  }
`;

const Icon = styled.div`
  margin-top: 4px;
  font-size: 1.05rem;
  padding: 10px 8px 8px 0;
`;

const CloseButton = styled.button`
  position: absolute;
  background: transparent;
  border: none;
  color: var(--text-color);
  cursor: pointer;
  font-size: 1.4rem;
  top: 8px;
  right: 8px;
`;

const BUttons = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  cursor: pointer;
  gap: 16px;
  margin: 16px;
`;

const ArchivedBanner = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 18px;
  /* Tinted amber strip that reads on both light and dark themes —
     the warning-color (#f59e0b) is the same in light, dark, system so
     the band is consistent. */
  background-color: rgba(245, 158, 11, 0.12);
  color: var(--warning-color);
  font-size: 0.85rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  border-bottom: 1px solid rgba(245, 158, 11, 0.3);
`;

const ReadOnlyWrap = styled.fieldset<{ $archived: boolean }>`
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
  pointer-events: ${(p) => (p.$archived ? 'none' : 'auto')};
  opacity: ${(p) => (p.$archived ? 0.7 : 1)};
  transition: opacity 120ms ease-in-out;
`;

const Section = styled.details`
  margin: 0 10px 8px;
  border: 1px solid var(--form-border-color);
  border-radius: var(--border-radius);
  color: var(--text-color);
  > summary {
    cursor: pointer;
    padding: 12px;
    font-weight: 600;
    background: var(--card-background-color);
    border-radius: var(--border-radius);
  }
  > summary:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }
  &:first-child {
    margin-top: 40px;
  }
`;
function EditorSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Section open={defaultOpen} data-editor-section={title}>
      <summary>{title}</summary>
      {children}
    </Section>
  );
}

const EditCard = () => {
  const showModal = selectors.useShowModal();
  const archiveCards = selectors.useArchiveCards();
  const lists = selectors.useLists();
  const setShowModal = actions.useSetShowModal();
  const navigate = useNavigate();
  const location = useLocation();
  const returnPath =
    (location.state as { backgroundLocation?: { pathname: string } } | null)?.backgroundLocation?.pathname ?? '/';

  const updateCard = kanbanActions.useUpdateCard();
  const addCheckBox = kanbanActions.useAddCheckBox();
  const updateCheckBox = kanbanActions.useUpdateCheckBox();
  const deleteCheckBox = kanbanActions.useDeleteCheckBox();
  const moveCheckBox = kanbanActions.useMoveCheckBox();
  const addComments = kanbanActions.useAddComments();
  const updateComments = kanbanActions.useUpdateComments();
  const deleteComments = kanbanActions.useDeleteComments();
  const archiveCard = kanbanActions.useArchiveCard();
  const restoreCard = kanbanActions.useRestoreCard();
  const deleteCard = kanbanActions.useDeleteCard();
  const copyCard = kanbanActions.useCopyCard();

  const { listId, cardId } = useParams();
  const list = React.useMemo(() => lists.find((l) => l.id === listId), [listId, lists]);
  const activeCard = React.useMemo(() => list?.cards.find((c) => c.id === cardId), [cardId, list?.cards]);
  const archivedCard = React.useMemo(
    () =>
      !activeCard || location.search.includes('archived=1') ? archiveCards.find((c) => c.id === cardId) : undefined,
    [cardId, activeCard, archiveCards, location.search]
  );
  const card = archivedCard ?? activeCard;
  const comments = React.useMemo(() => [...(card?.comments ?? [])].reverse(), [card]);
  const [isArchived, setArchived] = React.useState(Boolean(archivedCard));
  const [cloudInfo]=useCloudInfo();const readOnly=!!cloudInfo?.readonly;const [moving,setMoving]=React.useState(false);const isMoving=moving||readOnly;
  React.useEffect(() => {
    const finished = (event: MessageEvent) => {
      if (event.data?.type === 'work-item-move-finished') setMoving(false);
    };
    window.addEventListener('message', finished);
    return () => window.removeEventListener('message', finished);
  }, []);
  const titleRef = React.useRef<TitleHandle>(null);
  const convertTask = kanbanActions.useConvertTaskToWorkItem();
  const taskList = React.useMemo(
    () =>
      card?.checkboxes.map((c, index) => (
        <Draggable key={c.id} draggableId={c.id} index={index} isDragDisabled={isArchived || isMoving}>
          {(provided) => (
            <div ref={provided.innerRef} {...provided.draggableProps} {...provided.dragHandleProps}>
              <Task
                key={c.id}
                checkbox={c}
                onConvert={() => card && convertTask(card.id, c.id)}
                onEnter={(title) => {
                  if (!list || !card) {
                    return;
                  }

                  if (title.trim() === '') {
                    deleteCheckBox(list, card, c.id);
                    return;
                  }

                  updateCheckBox(list, card, {
                    ...c,
                    title,
                  });
                }}
                onChecked={(checked) => {
                  if (!list || !card) {
                    return;
                  }

                  updateCheckBox(list, card, {
                    ...c,
                    checked,
                  });
                }}
                onDelete={(checkbox) => {
                  if (!list || !card) {
                    return;
                  }

                  deleteCheckBox(list, card, checkbox.id);
                }}
              />
            </div>
          )}
        </Draggable>
      )),
    [card?.checkboxes, convertTask, isArchived, isMoving]
  );

  const onDragEnd = React.useCallback(
    (result: DropResult) => {
      if (!result.destination || !list || !card || isArchived || isMoving) {
        return;
      }

      switch (result.type) {
        case 'tasks': {
          moveCheckBox(list.id, card.id, result.source.index, result.destination.index);
          break;
        }

        default: {
          throw new Error('invalid type');
        }
      }
    },
    [list, card, isArchived, isMoving]
  );

  const handleEditDescription = React.useCallback(
    (description: string) => {
      if (!list || !card) {
        return;
      }

      updateCard(list, {
        ...card,
        description,
      });
    },
    [list, card]
  );

  const handleAddTask = React.useCallback(
    (text: string) => {
      if (!list || !card) {
        return;
      }

      addCheckBox(list, card, {
        id: uuid(),
        title: text,
        checked: false,
      });
    },
    [list, card]
  );

  const handleAddComment = React.useCallback(
    (comment: string) => {
      if (!list || !card) {
        return;
      }

      addComments(list, card, {
        id: uuid(),
        comment,
      });
    },
    [list, card]
  );

  const handleEditComment = React.useCallback(
    (c: CommentModel) => (text: string) => {
      if (!list || !card) {
        return;
      }

      updateComments(list, card, {
        ...c,
        comment: text,
      });
    },
    [list, card]
  );

  const handleDeleteComment = React.useCallback(
    (comment: CommentModel) => {
      if (!list || !card) {
        return;
      }

      deleteComments(list, card, comment.id);
    },
    [list, card]
  );

  const handleCopyCard = React.useCallback(() => {
    if (!list || !card) {
      return;
    }

    copyCard(card);
  }, [list, card]);

  const handleArchiveCard = React.useCallback(() => {
    if (!list || !card) {
      return;
    }

    archiveCard(list, card);
    setArchived(true);
  }, [list, card]);

  const handleRestoreCard = React.useCallback(() => {
    if (!list || !archivedCard) {
      return;
    }

    restoreCard(archivedCard);
    setArchived(false);
  }, [list, card]);

  const handleDeleteCard = React.useCallback(() => {
    if (!list || !archivedCard) {
      return;
    }

    deleteCard(archivedCard);
    navigate(returnPath);

    vscode.postMessage({
      type: 'info-message',
      message: `Delete ${archivedCard.title}`,
    });
  }, [list, card]);

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <Overlay
        onClick={(e: React.MouseEvent<HTMLDivElement>) => {
          if (showModal) {
            setShowModal(false);
            return;
          }

          // Ensure click is on the overlay itself, not a child element
          if (e.target === e.currentTarget) {
            if (list && card && !readOnly) {
              updateCard(list, card);
            }

            navigate(returnPath);
          }
        }}
      >
        <Container
          role="dialog"
          aria-label="Edit card"
          aria-modal="true"
          onClick={(e: React.MouseEvent<HTMLDivElement>) => {
            if (showModal) {
              setShowModal(false);
              return;
            }

            e.stopPropagation();
          }}
        >
          <CloseButton
            type="button"
            aria-label="Close card editor"
            onClick={() => {
              navigate(returnPath);
            }}
          >
            <MdClose />
          </CloseButton>
          {isArchived && (
            <ArchivedBanner>
              <MdOutlineArchive />
              <span>Archived — read only</span>
            </ArchivedBanner>
          )}
          <div key={card?.id}>
            <ReadOnlyWrap $archived={isArchived || isMoving} disabled={isArchived || isMoving}>
              <Line>
                <CardTitleHead>
                  <Icon>
                    <MdSubtitles />
                  </Icon>
                  <Title
                    ref={titleRef}
                    title={card?.title ?? ''}
                    fontSize={'large'}
                    width={'auto'}
                    onEnter={(title) => {
                      if (!list || !card) {
                        return;
                      }

                      updateCard(list, {
                        ...card,
                        title,
                      });
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Edit title"
                    className="editable-hint"
                    onClick={(e) => {
                      e.stopPropagation();
                      titleRef.current?.startEdit();
                    }}
                  >
                    <MdEdit aria-hidden />
                  </button>
                </CardTitleHead>
              </Line>
              {(globalThis as any).settings.showDescription && (
                <Line>
                  <Head>
                    <Icon>
                      <MdOutlineDescription />
                    </Icon>
                    <TextBaseBold>Description</TextBaseBold>
                  </Head>
                  <Description
                    description={card?.description ?? ''}
                    fontSize="medium"
                    onEnter={handleEditDescription}
                  />
                </Line>
              )}
              {list && card ? (
                <Line>
                  <LabelList list={list} card={card} />
                </Line>
              ) : (
                <></>
              )}
            </ReadOnlyWrap>
            <EditorSection title="Time" defaultOpen={false}>
              <ReadOnlyWrap $archived={isArchived || isMoving} disabled={isArchived || isMoving}>
                {card && (
                  <Line>
                    <RecurrenceField
                      card={card}
                      readOnly={isArchived || isMoving}
                      onChange={(changes) => {
                        if (list && !isArchived && !isMoving) updateCard(list, { ...card, ...changes });
                      }}
                    />
                  </Line>
                )}
                {card && (
                  <Line>
                    <Reminders
                      reminders={card.reminders}
                      readOnly={isArchived || readOnly}
                      onChange={(reminders) => {
                        if (list && !isArchived) updateCard(list, { ...card, reminders });
                      }}
                    />
                  </Line>
                )}
                {card && (
                  <Line>
                    <DeadlineField
                      value={effectiveDueDate(card)?.toISOString()}
                      readOnly={isArchived || isMoving}
                      onChange={(value) => {
                        if (list && !isArchived && !isMoving)
                          updateCard(list, {
                            ...card,
                            dueDate: value ? new Date(value) : undefined,
                            deadline: undefined,
                          });
                      }}
                    />
                  </Line>
                )}
              </ReadOnlyWrap>
              {card && (
                <Line>
                  <WorkItemHistory card={card} />
                </Line>
              )}
            </EditorSection>
            <EditorSection title="Fields" defaultOpen={false}>
              <ReadOnlyWrap $archived={isArchived || isMoving} disabled={isArchived || isMoving}>
                {card && (
                  <Line>
                    <WorkItemFields
                      card={card}
                      onChange={(changes) => {
                        if (list && !isArchived) updateCard(list, { ...card, ...changes });
                      }}
                    />
                  </Line>
                )}
              </ReadOnlyWrap>
            </EditorSection>
            <EditorSection title="Relational" defaultOpen={false}>
              <ReadOnlyWrap $archived={isArchived || isMoving} disabled={isArchived || isMoving}>
                {card && (
                  <Line>
                    <WorkItemRelationalFields
                      card={card}
                      onChange={(changes) => {
                        if (list && !isArchived && !isMoving) updateCard(list, { ...card, ...changes });
                      }}
                    />
                  </Line>
                )}
                {card && (
                  <Line>
                    <ParentField card={card} disabled={isArchived || isMoving} />
                  </Line>
                )}
                {card && (
                  <Line>
                    <WorkItemChildren card={card} onReveal={() => navigate(returnPath)} />
                  </Line>
                )}
                {card && (
                  <Line>
                    <WorkItemBookmarks
                      bookmarks={card.bookmarks ?? []}
                      readOnly={isArchived || isMoving}
                      onChange={(bookmarks) => {
                        if (list && !isArchived && !isMoving) updateCard(list, { ...card, bookmarks });
                      }}
                    />
                  </Line>
                )}
                {(globalThis as any).settings.showTaskList && (
                  <Line>
                    <Head>
                      <Icon>
                        <MdCheck />
                      </Icon>
                      <TextBaseBold>Task List</TextBaseBold>
                    </Head>
                    {card && card.checkboxes.length > 0 && (
                      <div style={{ margin: '8px 0' }}>
                        <ProgressBar
                          progress={
                            ((card.checkboxes.filter((c) => c.checked).length ?? 0) / (card.checkboxes.length ?? 1)) *
                            100
                          }
                        />
                      </div>
                    )}
                    <div
                      style={{
                        border: '1px solid var(--form-border-color)',
                        borderRadius: 'var(--border-radius)',
                        padding: '8px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        marginTop: '8px',
                      }}
                    >
                      <Droppable droppableId={card?.id ?? ''} type="tasks" isDropDisabled={isArchived || isMoving}>
                        {(provided) => (
                          <div ref={provided.innerRef}>
                            {taskList}
                            {provided.placeholder}
                          </div>
                        )}
                      </Droppable>
                      <AddItem
                        enableContinuousInput
                        addText="Add item"
                        placeholder="Add item"
                        type="primary"
                        fullWidth
                        onEnter={handleAddTask}
                      />
                    </div>
                  </Line>
                )}
              </ReadOnlyWrap>
            </EditorSection>
            <EditorSection title="Comments" defaultOpen={true}>
              <ReadOnlyWrap $archived={isArchived || isMoving} disabled={isArchived || isMoving}>
                <Line>
                  <AddComment addText="Post" placeholder="Enter a comment" type="primary" onEnter={handleAddComment} />
                  {comments.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '12px' }}>
                      {comments.map((c) => (
                        <Comment key={c.id} comment={c} onEnter={handleEditComment(c)} onDelete={handleDeleteComment} />
                      ))}
                    </div>
                  )}
                </Line>
              </ReadOnlyWrap>
            </EditorSection>
          </div>
          <BUttons>
            {!isArchived && card && (
              <Button
                text="Move to board..."
                disabled={isMoving}
                onClick={() => {
                  setMoving(true);
                  vscode.postMessage({ type: 'move-work-item', cardId: card.id, listId: list?.id ?? card.listId });
                }}
              />
            )}
            <Button text="Duplicate" icon={<MdContentCopy />} disabled={isMoving} onClick={handleCopyCard} />
            {!isArchived && (
              <Button text="Archive" icon={<MdOutlineArchive />} disabled={isMoving} onClick={handleArchiveCard} />
            )}
            {isArchived && (
              <Button text="Restore" icon={<MdRestore />} disabled={isMoving} onClick={handleRestoreCard} />
            )}
            {isArchived && (
              <Button
                text="Delete"
                icon={<MdOutlineDeleteOutline />}
                type="danger"
                disabled={isMoving}
                onClick={handleDeleteCard}
              />
            )}
          </BUttons>
        </Container>
      </Overlay>
    </DragDropContext>
  );
};

export { EditCard };
