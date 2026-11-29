import { DragTransitionGuard } from '../dragRecovery';
import { preferenceScopeKey } from '../../preferenceScopes';
import { usePreferenceSessions } from '../navigationStore';
import { useCreateColumn } from './CreateColumn';
import { useColumnColorDialog } from './ColumnColorDialog';
import { selectors, kanbanActions } from '../store';
import { useCardContextMenu } from './CardContextMenu';
import { vscode } from '../../vscode';
import * as React from 'react';
import { Droppable, Draggable } from 'react-beautiful-dnd';
import { styled } from 'styled-components';
import { type List, type Card } from '../models/kanban';
import { SidebarCard } from './SidebarCard';
import { taskFlash } from './taskFlash';
import { Input } from './shared/Input';

const Container = styled.div<{ $accentColor: string; $isDraggingOver: boolean; $flash?: number }>`
  position: relative;
  isolation: isolate;
  &:has([data-dragging='true']) {
    z-index: 100;
  }
  padding: 0 8px 0 11px;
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
  box-shadow: ${(p) => (p.$isDraggingOver ? `inset 0 0 0 2px ${p.$accentColor}` : 'none')};
  transition: box-shadow 120ms ease-in-out;
  ${taskFlash}
`;

const Header = styled.div<{ $accentColor: string }>`
  position: sticky;
  top: -8px;
  z-index: 4;
  background: var(--list-background-color);
  border-radius: 0 6px 0 0;
  margin: 0 -8px;
  padding: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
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
`;

const TitleWrap = styled.div`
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

const Title = styled.div`
  font-weight: 700;
  color: var(--main-color);
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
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

const Cards = styled.div<{ $collapsed: boolean; $isDraggingOver: boolean }>`
  min-height: ${(p) => (p.$collapsed ? (p.$isDraggingOver ? '40px' : '6px') : '24px')};
  background-color: ${(p) => (p.$collapsed && p.$isDraggingOver ? 'rgba(127, 127, 127, 0.08)' : 'transparent')};
  border-radius: 4px;
  transition:
    min-height 120ms ease-in-out,
    background-color 120ms ease-in-out;
`;

const AddRow = styled.div`
  margin-top: 4px;
`;

const AddButton = styled.button`
  width: 100%;
  background: transparent;
  border: 1px dashed var(--secondary-text-color);
  border-radius: 4px;
  padding: 4px;
  cursor: pointer;
  color: var(--secondary-text-color);
  font-size: 0.8rem;
  &:hover {
    background-color: var(--card-background-color);
  }
`;

type CardSettings = {
  showDescription: boolean;
  showLabels: boolean;
  showDueDate: boolean;
  showCheckboxCount: boolean;
};

type Props = {
  list: List;
  displayCards?: Card[];
  dragDisabled?: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  cardSettings: CardSettings;
  flashCardId?: string;
  flashToken?: number;
  selectedCardId: string | undefined;
  onSelectCard: (id: string) => void;
  onEditCard: (card: Card) => void;
  onDeleteCard: (card: Card) => void;
  onAddCard: (title: string) => void;
};

export const SidebarList = ({
  list,
  displayCards = list.cards,
  dragDisabled = false,
  collapsed,
  onToggleCollapse,
  cardSettings,
  flashCardId,
  flashToken,
  selectedCardId,
  onSelectCard,
  onEditCard,
  onDeleteCard,
  onAddCard,
}: Props) => {
  const [{ keys, boardId }] = usePreferenceSessions();
  const { columnDialog, onCreateColumn } = useCreateColumn(list.id);
  const { colorDialog, onChangeColor } = useColumnColorDialog(list);
  const lists = selectors.useLists();
  const moveList = kanbanActions.useMoveList();
  const index = lists.findIndex((item) => item.id === list.id);
  const { handlers, contextMenu } = useCardContextMenu({
    title: list.title,
    extraActions: [
      {
        label: boardId && keys.includes(preferenceScopeKey([{ boardId, listIds: [list.id] }])) ? 'Resume User Preference' : 'Start User Preference',
        onSelect: () => vscode.postMessage({ type: 'user-preference', listId: list.id }),
      },
      {
        label: 'Clear User Preference',
        onSelect: () => vscode.postMessage({ type: 'clear-user-preference', listId: list.id }),
      },
      { label: 'Insert column…', onSelect: onCreateColumn },
      { label: 'Change column color…', onSelect: onChangeColor },
      ...(index > 0 ? [{ label: 'Move column up', onSelect: () => moveList(index, index - 1) }] : []),
      ...(index >= 0 && index < lists.length - 1
        ? [{ label: 'Move column down', onSelect: () => moveList(index, index + 1) }]
        : []),
    ],
    enabled: true,
  });
  const [adding, setAdding] = React.useState(false);
  const [draft, setDraft] = React.useState('');

  const submit = () => {
    if (draft.trim().length > 0) {
      onAddCard(draft.trim());
    }

    setDraft('');
    setAdding(false);
  };

  const accentColor = list.color ?? 'var(--primary-color)';

  return (
    <Droppable droppableId={list.id} type="cards" isDropDisabled={dragDisabled}>
      {(provided, snapshot) => (
        <Container
          data-column-id={list.id}
          data-flash={flashToken}
          $flash={flashToken}
          $accentColor={accentColor}
          $isDraggingOver={snapshot.isDraggingOver}
        >
          <Header {...handlers} $accentColor={accentColor} tabIndex={0} data-column-header onClick={onToggleCollapse}>
            <TitleWrap>
              <Dot $color={accentColor} />
              <Title>
                {list.title}
                <Count>({displayCards.length})</Count>
              </Title>
            </TitleWrap>
            <Toggle>{collapsed ? '▸' : '▾'}</Toggle>
          </Header>
          {contextMenu}
          {colorDialog}
          {columnDialog}
          <Cards
            {...provided.droppableProps}
            ref={provided.innerRef}
            $collapsed={collapsed}
            $isDraggingOver={snapshot.isDraggingOver}
          >
            {!collapsed &&
              displayCards.map((c: Card, index: number) => (
                <Draggable key={c.id} draggableId={c.id} index={index} isDragDisabled={dragDisabled}>
                  {(p, dragSnapshot) => (
                    <DragTransitionGuard provided={p} snapshot={dragSnapshot}>
                    <div ref={p.innerRef} {...p.draggableProps} {...p.dragHandleProps} data-dragging={dragSnapshot.isDragging}>
                      <SidebarCard
                        card={c}
                        listId={list.id}
                        flashToken={c.id === flashCardId ? flashToken : undefined}
                        selected={c.id === selectedCardId}
                        settings={cardSettings}
                        accentColor={accentColor}
                        onClick={() => {
                          onSelectCard(c.id);
                          onEditCard(c);
                        }}
                        onEditChild={(child) => onEditCard(child)}
                        onEdit={() => {
                          onEditCard(c);
                        }}
                        onMove={() => vscode.postMessage({ type: 'move-work-item', cardId: c.id, listId: list.id })}
                        onDelete={() => {
                          onDeleteCard(c);
                        }}
                      />
                    </div>
                    </DragTransitionGuard>
                  )}
                </Draggable>
              ))}
            {provided.placeholder}
          </Cards>
          {!collapsed && (
            <>
              <AddRow>
                {adding ? (
                  <Input
                    autoFocus
                    value={draft}
                    placeholder="Card title…"
                    style={{ borderColor: accentColor }}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                      setDraft(e.target.value);
                    }}
                    onBlur={submit}
                    onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                      if (e.key === 'Enter') submit();
                      if (e.key === 'Escape') {
                        setDraft('');
                        setAdding(false);
                      }
                    }}
                  />
                ) : (
                  <AddButton
                    onClick={() => {
                      setAdding(true);
                    }}
                  >
                    + Add card
                  </AddButton>
                )}
              </AddRow>
            </>
          )}
        </Container>
      )}
    </Droppable>
  );
};
