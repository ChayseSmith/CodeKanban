import { useCardContextMenu } from './CardContextMenu';
import * as React from 'react';
import { styled } from 'styled-components';
import { vscode } from '../../vscode';
import { type Card } from '../models/kanban';

const References = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 8px;
  color: var(--secondary-text-color);
  font-size: 0.8rem;
  a,
  button {
    color: var(--card-text-color, var(--primary-color));
    font: inherit;
    background: transparent;
    border: none;
    padding: 0;
    cursor: pointer;
    overflow-wrap: anywhere;
    text-decoration: underline;
  }
  a:focus-visible,
  button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }
`;

export function WorkItemReferences({
  card,
}: {
  card: Pick<
    Card,
    'adoWorkItem' | 'smItem' | 'storyPoints' | 'priority' | 'difficultyEstimation' | 'recurring' | 'iteration'
  >;
}) {
  if (
    card.adoWorkItem === undefined &&
    !card.smItem &&
    card.storyPoints === undefined &&
    card.priority === undefined &&
    card.difficultyEstimation == null &&
    !card.recurring &&
    card.iteration === undefined
  )
    return null;
  return (
    <References onClick={(event) => event.stopPropagation()}>
      {(card.recurring || card.iteration !== undefined) && <span>Iteration: {card.iteration ?? 0}</span>}
      {card.recurring && <span>Recurring</span>}
      {card.storyPoints !== undefined && <span>Story Points: {card.storyPoints}</span>}
      {card.priority !== undefined && <span>Priority: {card.priority}</span>}
      {card.difficultyEstimation != null && <span>Difficulty Estimation: {card.difficultyEstimation}</span>}
      {card.adoWorkItem !== undefined && <AdoReference id={card.adoWorkItem} />}
      {card.smItem && (
        <span>
          SM Item:{' '}
          <button
            type="button"
            title="Copy SM Item"
            onClick={() => {
              vscode.postMessage({ type: 'copy-work-item-reference', value: card.smItem });
            }}
          >
            {card.smItem}
          </button>
        </span>
      )}
    </References>
  );
}

function AdoReference({ id }: { id: number }) {
  const prefix = window.settings?.adoUrl?.trim() ?? '';
  const url = prefix ? `${prefix}${id}` : '';
  const { handlers, contextMenu } = useCardContextMenu({
    title: `ADO work item ${id}`,
    extraActions: [
      ...(url ? [{ label: 'Copy link', onSelect: () => vscode.postMessage({ type: 'copy-work-item-reference', value: url }) }] : []),
      {
        label: 'Copy work item number',
        onSelect: () => vscode.postMessage({ type: 'copy-work-item-reference', value: String(id) }),
      },
    ],
  });
  return (
    <>
      {url ? <a
        {...handlers}
        href={url}
        title={`ADO work item ${id}`}
        onClick={(event) => {
          event.preventDefault();
          vscode.postMessage({ type: 'open', url });
        }}
      >
        ADO Link
      </a> : <button type="button" {...handlers} title={`ADO work item ${id}`}>ADO: {id}</button>}
      {contextMenu}
    </>
  );
}
