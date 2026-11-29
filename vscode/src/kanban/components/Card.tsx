import { effectiveDueDate } from '../dueDate';
import { cardTextColors } from './cardTextColors';
import { useMoveToColumn } from './MoveToColumn';
import { WorkItemChildren } from './WorkItemChildren';
import { useParentPicker, WorkItemParent, useWorkItemTaskConversion } from './WorkItemParent';
import { CardChecklist } from './CardChecklist';
import { useCardContextMenu } from './CardContextMenu';
import { vscode } from '../../vscode';
import { WorkItemReferences } from './WorkItemReferences';
import { format } from 'date-fns/format';
import { sub } from 'date-fns/sub';
import * as React from 'react';
import { ReminderSummary } from './Reminders';
import { FaRegComment } from 'react-icons/fa';
import { MdDateRange } from 'react-icons/md';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { styled } from 'styled-components';
import { useAutoFocus } from '../hooks/useAutoFocus';
import { type Card as CardModel } from '../models/kanban';
import { actions, selectors, kanbanActions } from '../store';
import { hexToRgba } from '../utils';
import { TextXs } from './shared/Text';

const Container = styled.div`
  ${cardTextColors}
  min-height: 20px;
  padding: 8px;
  margin-bottom: 8px;
  border-radius: var(--border-radius);
  background-color: var(--card-background-color, var(--secondary-background-color));
  border: 1px solid var(--form-border-color);
  cursor: pointer;
  box-sizing: content-box;
  box-shadow: var(--shadow-sm);
  transition: box-shadow 120ms ease-in-out;
  &:hover {
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.08);
  }
`;

const Input = styled.textarea.attrs({
  autoFocus: true,
})`
  font-family: var(--font-family);
  min-height: 56px;
  overflow: hidden;
  resize: none;
  border: none;
  outline: none;
  background-color: transparent;
  color: var(--text-color);
  font-size: 1rem;
  line-height: 1.5rem;
  margin: 0px;
  padding: 0px;
  &:focus {
    outline: none;
  }
`;

const Title = styled.div<{ $columnColor: string }>`
  width: 100%;
  color: ${(p) => p.$columnColor};
  font-size: 1rem;
  line-height: 1.5rem;
  word-break: break-all;
`;

const Labels = styled.div`
  display: flex;
  align-items: center;
  margin-bottom: 8px;
  flex-wrap: wrap;
  gap: 4px;
`;

const CardInfo = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 8px;
  margin-left: 8px;
  color: var(--card-text-color);
`;

const CardInfoIcon = styled.div`
  margin-right: 2px;
`;

const Label = styled.div`
  font-size: 0.8rem;
  line-height: 1.25rem;
  border-radius: var(--border-radius);
  margin-right: 2px;
  font-weight: 500;
  padding: 1px 8px;
  border: 1px solid transparent;
`;

type Properties = {
  card: CardModel;
  isEdit?: boolean;
  editable?: boolean;
  onEnter?: (card: CardModel) => void;
  onBlur?: (card: CardModel) => void;
};

export const Card = ({ card, onEnter, onBlur, editable = true, isEdit = false }: Properties) => {
  const location = useLocation();
  const navigate = useNavigate();
  const lists = selectors.useLists();
  const deleteCard = kanbanActions.useDeleteActiveCard();
  const setAddCard = actions.useSetAddingCard();
  const [isComposing, setIsComposing] = React.useState(false);
  const [state, setState] = React.useState<{
    card: CardModel;
    isEdit: boolean;
  }>({ card, isEdit });
  React.useEffect(() => {
    setState({ card, isEdit });
  }, [card, isEdit]);
  const handleKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== 'Enter' || isComposing || e.shiftKey) {
        return;
      }

      if (!state.card.title) {
        return;
      }

      if (onEnter) {
        onEnter(state.card);
      }

      setState({ ...state, isEdit: false });
    },
    [state.card, isComposing]
  );
  const inputReference = useAutoFocus();

  const dueDate = effectiveDueDate(state.card);
  const isOneDayLeft = React.useMemo(
    () =>
      dueDate
        ? format(Date.now(), 'yyyy-MM-dd') ===
          format(
            sub(dueDate, {
              days: 1,
            }),
            'yyyy-MM-dd'
          )
        : false,
    [dueDate]
  );

  const isDueDate = React.useMemo(
    () => (dueDate ? format(dueDate, 'yyyy-MM-dd') === format(Date.now(), 'yyyy-MM-dd') : false),
    [dueDate]
  );

  const dueDateColor = React.useMemo(
    () => (isDueDate ? '#FF4500' : isOneDayLeft ? '#FF7F50' : 'var(--primary-color)'),
    [isDueDate, isOneDayLeft]
  );
  const sortedLabels = React.useMemo(
    () => state.card.labels.sort((a, b) => a.title.localeCompare(b.title)),
    [state.card.labels]
  );

  const owner = lists.find((list) => list.cards.some((item) => item.id === card.id));
  const taskConversion = useWorkItemTaskConversion(card);
  const { onParent, picker } = useParentPicker(card);
  const { onMoveToColumn, columnPicker } = useMoveToColumn(card);
  const { handlers, contextMenu } = useCardContextMenu({
    title: card.title,
    onParent,
    onMoveToColumn,
    ...taskConversion,
    enabled: editable && !state.isEdit,
    onEdit: () =>
      navigate(`/list/${encodeURIComponent(owner?.id ?? card.listId)}/card/${encodeURIComponent(card.id)}`, {
        state: { backgroundLocation: location },
      }),
    onDelete: () => deleteCard(owner?.id ?? card.listId, card.id),
    onMove: () => vscode.postMessage({ type: 'move-work-item', listId: owner?.id ?? card.listId, cardId: card.id }),
  });

  return (
    <Container
      {...handlers}
      tabIndex={editable && !state.isEdit ? 0 : undefined}
      aria-label={`Work item ${card.title}`}
      data-story-id={card.id}
      onClick={(e: React.MouseEvent<HTMLDivElement>) => {
        // Prevent click from bubbling up when in edit mode
        if (state.isEdit) {
          e.stopPropagation();
        }
      }}
    >
      {editable ? (
        state.isEdit ? (
          <Input
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
              const card = { ...state.card, title: e.target.value };
              setState({
                ...state,
                card,
              });
              setAddCard(card);
            }}
            value={state.card.title}
            onCompositionStart={() => {
              setIsComposing(true);
            }}
            onCompositionEnd={() => {
              setIsComposing(false);
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => {
              if (state.card.title.trim() && onBlur) {
                onBlur(state.card);
              }
            }}
            placeholder={'Enter title of card'}
            ref={inputReference}
          />
        ) : (
          <Link
            key={card.id}
            to={{
              pathname: `/list/${state.card.listId}/card/${state.card.id}`,
            }}
            state={{ backgroundLocation: location }}
          >
            {sortedLabels.length > 0 && (
              <Labels>
                {sortedLabels.map((l) => (
                  <Label
                    key={l.id}
                    style={{
                      backgroundColor: hexToRgba(l.color, 0.15),
                      color: 'var(--card-text-color)',

                      borderColor: hexToRgba(l.color, 0.3),
                    }}
                  >
                    {l.title}
                  </Label>
                ))}
              </Labels>
            )}
            <Title $columnColor={owner?.color ?? 'var(--primary-color)'}>{state.card.title}</Title>
            <ReminderSummary reminders={state.card.reminders} />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
              }}
            >
              {dueDate && (
                <CardInfo>
                  <CardInfoIcon style={{ color: dueDateColor }}>
                    <MdDateRange />
                  </CardInfoIcon>
                  <div
                    style={{
                      marginBottom: '2px',
                      color: 'var(--card-text-color)',
                    }}
                  >
                    <TextXs>{typeof dueDate === 'string' ? dueDate : dueDate.toLocaleString()}</TextXs>
                  </div>
                </CardInfo>
              )}
              {state.card.comments.length > 0 && (
                <CardInfo>
                  <CardInfoIcon>
                    <FaRegComment />
                  </CardInfoIcon>
                  <div style={{ marginBottom: '2px' }}>
                    <TextXs>{state.card.comments.length}</TextXs>
                  </div>
                </CardInfo>
              )}
            </div>
          </Link>
        )
      ) : (
        <>
          {state.card.labels.length > 0 && (
            <Labels>
              {state.card.labels.map((l) => (
                <Label key={l.id} style={{ backgroundColor: l.color }}>
                  {l.title}
                </Label>
              ))}
            </Labels>
          )}
          <Title $columnColor={owner?.color ?? 'var(--primary-color)'}>{state.card.title}</Title>
          <ReminderSummary reminders={state.card.reminders} />
        </>
      )}
      {!state.isEdit && <CardChecklist card={state.card} listId={owner?.id} readOnly={!editable} />}
      {!state.isEdit && <WorkItemReferences card={state.card} />}
      <WorkItemParent card={card} />
      <WorkItemChildren card={card} menuEnabled={editable && !state.isEdit} onEdit={editable ? (child, listId) => navigate(`/list/${encodeURIComponent(listId)}/card/${encodeURIComponent(child.id)}`, { state: { backgroundLocation: location } }) : undefined} />
      {picker}
      {columnPicker}
      {contextMenu}
    </Container>
  );
};
