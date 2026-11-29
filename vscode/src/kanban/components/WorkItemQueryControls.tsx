import * as React from 'react';
import { styled } from 'styled-components';
import {
  emptyQuery,
  queryFields,
  queryActive,
  isNumericField,
  type QueryField,
  type WorkItemQuery,
  type QueryRule,
} from '../workItemQuery';
const Controls = styled.div`
  position: sticky;
  top: 0;
  z-index: 10;
  flex-shrink: 0;
  max-height: 60vh;
  overflow-y: auto;
  background: var(--main-background-color);
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px;
  color: var(--text-color);
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1 1 140px;
    font-size: 0.8rem;
    min-width: 0;
  }
  input,
  select,
  button {
    font: inherit;
    color: var(--text-color);
    background: var(--card-background-color);
    border: 1px solid var(--form-border-color);
    border-radius: 4px;
    padding: 5px;
    min-width: 0;
  }
  input,
  select {
    width: 100%;
    box-sizing: border-box;
  }
  .search {
    flex-basis: 100%;
  }
  details {
    width: 100%;
  }
  summary {
    cursor: pointer;
    font-size: 0.85rem;
  }
  .filter-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 8px;
    align-items: end;
  }
  .rule {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    width: 100%;
    align-items: end;
  }
  small {
    width: 100%;
  }
`;
export function WorkItemQueryControls({
  value,
  onChange,
  searchLabel,
  audit = false,
  onClear,
  crossBoardDrag = false,
}: {
  value: WorkItemQuery;
  onChange: (value: WorkItemQuery) => void;
  searchLabel: string;
  audit?: boolean;
  onClear?: () => void;
  crossBoardDrag?: boolean;
}) {
  const fields = (Object.keys(queryFields) as QueryField[]).filter(
    (field) => audit || (field !== 'action' && field !== 'time')
  );
  const options = fields.map((field) => (
    <option key={field} value={field}>
      {queryFields[field]}
    </option>
  ));
  const changeRule = (index: number, changes: Partial<QueryRule>) =>
    onChange({ ...value, rules: value.rules.map((rule, i) => (i === index ? { ...rule, ...changes } : rule)) });
  return (
    <Controls onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
      <details>
        <summary>Search, filters and sorting{queryActive(value) ? ' (active)' : ''}</summary>
        <div className="filter-controls">
        <label className="search">
          {searchLabel}
          <input
            type="search"
            placeholder="Search all work item fields"
            value={value.search}
            onChange={(event) => onChange({ ...value, search: event.target.value })}
          />
        </label>
      {value.rules.map((rule, index) => (
        <div className="rule" key={index}>
          <label>
            Filter field {index + 1}
            <select
              value={rule.field}
              onChange={(event) =>
                changeRule(index, { field: event.target.value as QueryField, operator: 'eq', value: '' })
              }
            >
              {options}
            </select>
          </label>
          <label>
            Comparison {index + 1}
            <select
              value={rule.operator}
              onChange={(event) => changeRule(index, { operator: event.target.value as QueryRule['operator'] })}
            >
              <option value="contains">Contains</option>
              <option value="eq">Equals</option>
              <option value="gte">At least / on or after</option>
              <option value="lte">At most / on or before</option>
              <option value="empty">{rule.field === 'dueDate' ? 'No due date' : 'Is empty'}</option>
              {rule.field === 'dueDate' && <option value="overdue">Overdue</option>}
              <option value="filled">Is filled</option>
            </select>
          </label>
          {rule.operator !== 'empty' && rule.operator !== 'filled' && rule.operator !== 'overdue' && (
            <label>
              Filter value {index + 1}
              <input
                type={
                  rule.operator !== 'contains' && (rule.field === 'dueDate' || rule.field === 'time')
                    ? 'datetime-local'
                    : isNumericField(rule.field) && rule.operator !== 'contains'
                      ? 'number'
                      : 'text'
                }
                step="any"
                value={rule.value}
                onChange={(event) => changeRule(index, { value: event.target.value })}
              />
            </label>
          )}
          <button
            type="button"
            aria-label={`Remove filter ${index + 1}`}
            onClick={() => onChange({ ...value, rules: value.rules.filter((_, i) => i !== index) })}
          >
            Remove
          </button>
        </div>
      ))}
      {!!value.rules.length && <small>All filters must match.</small>}
      <button
        type="button"
        onClick={() =>
          onChange({ ...value, rules: [...value.rules, { field: 'priority', operator: 'eq', value: '' }] })
        }
      >
        Add filter
      </button>
      <label>
        Sort by
        <select
          value={value.sort}
          onChange={(event) => onChange({ ...value, sort: event.target.value as WorkItemQuery['sort'] })}
        >
          <option value="">{audit ? 'Newest first' : 'Board order'}</option>
          {options}
        </select>
      </label>
      <label>
        Sort direction
        <select
          disabled={!value.sort}
          value={value.direction}
          onChange={(event) => onChange({ ...value, direction: event.target.value as WorkItemQuery['direction'] })}
        >
          <option value="asc">Ascending</option>
          <option value="desc">Descending</option>
        </select>
      </label>
      <button
        type="button"
        onClick={() => {
          onChange(emptyQuery());
          onClear?.();
        }}
      >
        Clear filters
      </button>
      {!audit && queryActive(value) && <small>{crossBoardDrag ? 'Clear search, filters, and sorting to reorder cards within a column.' : 'Clear search, filters, and sorting to drag cards.'}</small>}
        </div>
      </details>
    </Controls>
  );
}
