import * as React from 'react';
import { styled } from 'styled-components';
import { type Card } from '../models/kanban';

const History = styled.details`
  margin: 12px 0;
  color: var(--text-color);
  font-size: 0.85rem;
  summary {
    cursor: pointer;
  }
  ol {
    padding-left: 20px;
  }
  li {
    margin: 8px 0;
    overflow-wrap: anywhere;
  }
  time {
    display: block;
    color: var(--secondary-text-color);
  }
`;
export function WorkItemHistory({ card }: { card: Card }) {
  const entries = [...(card.columnHistory ?? [])].reverse();
  return (
    <History>
      <summary>Work item history ({entries.length})</summary>
      {!entries.length ? (
        <p>No column moves recorded.</p>
      ) : (
        <ol>
          {entries.map((entry, index) => (
            <li key={`${entry.at}-${index}`}>
              <time dateTime={entry.at} title={entry.at}>
                {new Date(entry.at).toLocaleString()}
              </time>
              <span>
                {entry.fromColumnTitle} {'\u2192'} {entry.toColumnTitle}
              </span>
              {entry.fromBoard && entry.toBoard && entry.fromBoard !== entry.toBoard && (
                <small style={{ display: 'block' }}>
                  {entry.fromBoard} {'\u2192'} {entry.toBoard}
                </small>
              )}
            </li>
          ))}
        </ol>
      )}
    </History>
  );
}
