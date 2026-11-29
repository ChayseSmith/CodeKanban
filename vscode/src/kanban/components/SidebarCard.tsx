import { effectiveDueDate } from '../dueDate';
import { cardTextColors } from './cardTextColors';
import { useMoveToColumn } from './MoveToColumn';
import { WorkItemChildren } from './WorkItemChildren';
import { useParentPicker, WorkItemParent, useWorkItemTaskConversion } from './WorkItemParent';
import { CardChecklist } from './CardChecklist';
import { WorkItemReferences } from './WorkItemReferences';
import * as React from 'react';
import { ReminderSummary } from './Reminders';
import { useCardContextMenu } from './CardContextMenu';
import { vscode } from '../../vscode';
import { styled } from 'styled-components';
import { type Card } from '../models/kanban';
import { taskFlash } from './taskFlash';
import { hexToRgba } from '../utils';

const Container = styled.div<{ $selected: boolean; $accentColor: string; $flash?: number }>`
  ${taskFlash}
  ${cardTextColors}
  background-color: var(--card-background-color);
  border: 1px solid ${(p) => (p.$selected ? p.$accentColor : 'var(--form-border-color)')};
  border-radius: 4px;
  padding: 8px;
  margin-bottom: 6px;
  cursor: grab;
  font-size: 0.85rem;
  box-shadow: var(--shadow-sm);
  transition:
    box-shadow 120ms ease-in-out,
    border-color 120ms ease-in-out;
  &:hover {
    box-shadow: 0 4px 10px rgba(0, 0, 0, 0.08);
  }
`;

const Title = styled.div<{ $columnColor: string }>`
  color: ${(p) => p.$columnColor};
  font-weight: 400;
  margin-bottom: 4px;
  word-break: break-word;
`;

const Description = styled.div`
  color: var(--secondary-text-color);
  font-size: 0.75rem;
  margin-bottom: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Labels = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
`;

const LabelPill = styled.span<{ $color: string }>`
  background-color: ${(p) => hexToRgba(p.$color, 0.15)};
  color: var(--card-text-color);
  border: 1px solid ${(p) => hexToRgba(p.$color, 0.3)};
  border-radius: 8px;
  font-size: 0.7rem;
  font-weight: 500;
  padding: 1px 8px;
`;

const Footer = styled.div`
  display: flex;
  gap: 8px;
  margin-top: 4px;
  font-size: 0.7rem;
  color: var(--secondary-text-color);
`;

const Checklist = styled.details`
  margin-top: 6px;
  color: var(--secondary-text-color);
  summary {
    cursor: pointer;
    font-size: 0.75rem;
  }
`;

type Settings = {
  showDescription: boolean;
  showLabels: boolean;
  showDueDate: boolean;
  showCheckboxCount: boolean;
};

type Props = {
  card: Card;
  listId?: string;
  flashToken?: number;
  selected: boolean;
  settings: Settings;
  accentColor: string;
  onClick: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onMove?: () => void;
  onOpenInNewWindow?: () => void;
  onEditChild?: (child: Card, listId: string) => void;
};

export const SidebarCard = ({
  card,
  listId,
  flashToken,
  selected,
  settings,
  accentColor,
  onClick,
  onEdit,
  onDelete,
  onMove,
  onOpenInNewWindow,
  onEditChild,
}: Props) => {
  const taskConversion = useWorkItemTaskConversion(card);
  const { onParent, picker } = useParentPicker(card);
  const { onMoveToColumn, columnPicker } = useMoveToColumn(card);
  const { handlers, contextMenu } = useCardContextMenu({
    title: card.title,
    extraActions: onOpenInNewWindow ? [{ label: 'Open in new window', onSelect: onOpenInNewWindow }] : [],
    onParent,
    onMoveToColumn,
    ...taskConversion,
    onEdit,
    onDelete,
    onMove: onMove ?? (() => vscode.postMessage({ type: 'move-work-item', cardId: card.id, listId: card.listId })),
  });
  const firstLine = card.description.split('\n')[0] ?? '';
  const dueDateLabel = effectiveDueDate(card)?.toLocaleString();

  return (
    <Container
      {...handlers}
      tabIndex={0}
      aria-label={`Work item ${card.title}`}
      data-story-id={card.id}
      data-flash={flashToken}
      $flash={flashToken}
      $selected={selected}
      $accentColor={accentColor}
      onClick={onClick}
    >
      <Title $columnColor={accentColor}>{card.title}</Title>
      {settings.showDescription && firstLine && <Description>{firstLine}</Description>}
      {settings.showLabels && card.labels.length > 0 && (
        <Labels>
          {card.labels.map((l) => (
            <LabelPill key={l.id} $color={l.color}>
              {l.title}
            </LabelPill>
          ))}
        </Labels>
      )}
      {settings.showDueDate && dueDateLabel && (
        <Footer>
          <span>📅 {dueDateLabel}</span>
        </Footer>
      )}
      {settings.showCheckboxCount && card.checkboxes.length > 0 && (
        <Checklist
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <summary>
            Tasks ({card.checkboxes.filter((task) => task.checked).length}/{card.checkboxes.length})
          </summary>
          <CardChecklist card={card} listId={listId} />
        </Checklist>
      )}
      <WorkItemReferences card={card} />
      <ReminderSummary reminders={card.reminders} />
      <WorkItemParent card={card} />
      <WorkItemChildren card={card} onEdit={onEditChild} openInNewWindow={!!onOpenInNewWindow} />
      {picker}
      {columnPicker}
      {contextMenu}
    </Container>
  );
};
