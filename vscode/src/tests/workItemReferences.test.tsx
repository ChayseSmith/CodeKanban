// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { Card } from '../kanban/components/Card';
import { SidebarCard } from '../kanban/components/SidebarCard';
import { WorkItemFields, WorkItemRelationalFields } from '../kanban/components/WorkItemFields';
import { WorkItemReferences } from '../kanban/components/WorkItemReferences';
import { fromJson, toJson, newCard } from '../kanban/models/kanban';
import { buildInitialKanban } from '../buildInitialKanban';

const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../vscode', () => ({ vscode: { postMessage } }));
const card = {
  id: 'card',
  listId: 'list',
  title: 'Story',
  description: '',
  dueDate: undefined,
  labels: [],
  checkboxes: [],
  comments: [],
  adoWorkItem: 123671,
  smItem: 'RITM8176321',
};
beforeEach(() => {
  postMessage.mockClear();
  Object.assign(window, { settings: { adoUrl: 'https://dev.azure.com/org/project/_workitems/edit/' } });
});
afterEach(cleanup);

describe('work item references', () => {
  it('opens the exact ADO URL and copies the exact SM value without opening the card', () => {
    const openCard = vi.fn();
    render(
      <div onClick={openCard}>
        <WorkItemReferences card={card} />
      </div>
    );
    const url = 'https://dev.azure.com/org/project/_workitems/edit/123671';
    expect(screen.getByRole('link', { name: 'ADO Link' }).getAttribute('href')).toBe(url);
    fireEvent.click(screen.getByRole('link', { name: 'ADO Link' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'open', url });
    fireEvent.click(screen.getByRole('button', { name: 'RITM8176321' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'copy-work-item-reference', value: 'RITM8176321' });
    expect(openCard).not.toHaveBeenCalled();
  });
  it('copies the ADO URL and work item number from its own context menu without opening the card', () => {
    const parentMenu = vi.fn();
    render(
      <div onContextMenu={parentMenu}>
        <WorkItemReferences card={card} />
      </div>
    );
    const link = screen.getByRole('link', { name: 'ADO Link' });
    fireEvent.contextMenu(link);
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Copy link',
      'Copy work item number',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy link' }));
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'copy-work-item-reference',
      value: link.getAttribute('href'),
    });
    fireEvent.keyDown(link, { key: 'F10', shiftKey: true });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy work item number' }));
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'copy-work-item-reference', value: '123671' });
    expect(parentMenu).not.toHaveBeenCalled();
    expect(postMessage.mock.calls.some(([message]) => message.type === 'open')).toBe(false);
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('shows the number without a link when the prefix is empty', () => {
    Object.assign(window, { settings: { adoUrl: '' } });
    render(<WorkItemReferences card={card} />);
    expect(screen.queryByRole('link', { name: 'ADO Link' })).toBeNull();
    fireEvent.contextMenu(screen.getByRole('button', { name: 'ADO: 123671' }));
    expect(screen.queryByRole('menuitem', { name: 'Copy link' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Copy work item number' })).toBeTruthy();
  });
  it('hides empty references', () => {
    const { container } = render(<WorkItemReferences card={{}} />);
    expect(container.textContent).toBe('');
  });
  it('shows references on the full board without nesting interactive elements in its card link', () => {
    render(
      <MemoryRouter>
        <Card card={card} />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'ADO Link' }).parentElement!.closest('a')).toBeNull();
    expect(screen.getByRole('button', { name: 'RITM8176321' }).closest('a')).toBeNull();
  });
  it('shows references on sidebar cards without triggering selection', () => {
    const select = vi.fn();
    render(
      <SidebarCard
        card={card}
        selected={false}
        accentColor="#000"
        settings={{ showDescription: true, showLabels: true, showDueDate: true, showCheckboxCount: true }}
        onClick={select}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'RITM8176321' }));
    expect(select).not.toHaveBeenCalled();
  });
  it('edits, validates and clears the optional fields', () => {
    const onChange = vi.fn();
    render(<WorkItemRelationalFields card={card} onChange={onChange} />);
    const ado = screen.getByLabelText('ADO WorkItem');
    fireEvent.blur(ado, { target: { value: '0' } });
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(ado, { target: { value: '456' } });
    expect(onChange).toHaveBeenLastCalledWith({ adoWorkItem: 456 });
    fireEvent.blur(ado, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith({ adoWorkItem: undefined });
    fireEvent.blur(screen.getByLabelText('SM Item'), { target: { value: 'RITM000002' } });
    expect(onChange).toHaveBeenLastCalledWith({ smItem: 'RITM000002' });
    fireEvent.blur(screen.getByLabelText('SM Item'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith({ smItem: undefined });
  });
  it('round trips optional fields and continues to load old boards', async () => {
    const board = buildInitialKanban(['Doing']);
    board.lists[0].cards.push({ ...card, listId: board.lists[0].id });
    const decoded = await fromJson(toJson(board));
    expect(decoded.lists[0].cards[0]).toMatchObject({ adoWorkItem: 123671, smItem: 'RITM8176321' });
    delete board.lists[0].cards[0].adoWorkItem;
    delete board.lists[0].cards[0].smItem;
    expect((await fromJson(toJson(board))).lists[0].cards[0].adoWorkItem).toBeUndefined();
  });
});

it('places New ADO User Story beside the number and requests creation without modifying fields', () => {
  const onChange = vi.fn();
  render(<WorkItemRelationalFields card={card} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'New ADO User Story' }));
  expect(postMessage).toHaveBeenCalledWith({ type: 'new-ado-user-story', cardId: 'card', listId: 'list' });
  expect((screen.getByLabelText('ADO WorkItem') as HTMLInputElement).value).toBe('123671');
  expect(onChange).not.toHaveBeenCalled();
});

it('defaults new item numbers and preserves numeric fields through save and reload', async () => {
  const board = buildInitialKanban(['Doing']);
  const fresh = newCard('numeric', board.lists[0].id);
  expect(fresh).toMatchObject({ storyPoints: 2, priority: 2 });
  board.lists[0].cards.push({ ...fresh, title: 'Numbers', storyPoints: 3.5, priority: -4 });
  expect((await fromJson(toJson(board))).lists[0].cards[0]).toMatchObject({ storyPoints: 3.5, priority: -4 });
});

it('edits numeric fields, enforces the story point minimum, clears, and resets on right-click', () => {
  const onChange = vi.fn();
  const parentMenu = vi.fn();
  render(
    <div onContextMenu={parentMenu}>
      <WorkItemFields card={{}} onChange={onChange} />
    </div>
  );
  const points = screen.getByLabelText('Story Points') as HTMLInputElement;
  const priority = screen.getByLabelText('Priority') as HTMLInputElement;
  expect(points.value).toBe('2');
  expect(priority.value).toBe('2');
  expect(points.min).toBe('2');
  expect(priority.min).toBe('');
  fireEvent.change(points, { target: { value: '6' } });
  expect(onChange).toHaveBeenLastCalledWith({ storyPoints: 6 });
  fireEvent.change(points, { target: { value: '1' } });
  expect(onChange).toHaveBeenLastCalledWith({ storyPoints: 6 });
  fireEvent.blur(points);
  expect(points.value).toBe('2');
  expect(onChange).toHaveBeenLastCalledWith({ storyPoints: 2 });
  for (const value of ['0', '-5', '2.5']) {
    fireEvent.change(priority, { target: { value } });
    expect(onChange).toHaveBeenLastCalledWith({ priority: Number(value) });
  }
  fireEvent.change(priority, { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith({ priority: undefined });
  fireEvent.contextMenu(priority);
  expect(priority.value).toBe('2');
  expect(onChange).toHaveBeenLastCalledWith({ priority: 2 });
  fireEvent.contextMenu(points);
  expect(onChange).toHaveBeenLastCalledWith({ storyPoints: 2 });
  expect(parentMenu).not.toHaveBeenCalled();
});

it('shows story points and zero priority on board and sidebar cards', () => {
  const numeric = { ...card, storyPoints: 5, priority: 0 };
  render(
    <MemoryRouter>
      <Card card={numeric} />
      <SidebarCard
        card={numeric}
        selected={false}
        accentColor="#000"
        settings={{ showDescription: true, showLabels: true, showDueDate: true, showCheckboxCount: true }}
        onClick={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    </MemoryRouter>
  );
  expect(screen.getAllByText('Story Points: 5')).toHaveLength(2);
  expect(screen.getAllByText('Priority: 0')).toHaveLength(2);
});

it('starts Difficulty Estimation empty and supports editing, clearing, and resetting', () => {
  function Editor() {
    const [item, setItem] = React.useState<Parameters<typeof WorkItemFields>[0]['card']>({});
    return (
      <>
        <WorkItemFields card={item} onChange={(changes) => setItem((current) => ({ ...current, ...changes }))} />
        <WorkItemReferences card={item} />
      </>
    );
  }
  render(<Editor />);
  const input = screen.getByLabelText('Difficulty Estimation') as HTMLInputElement;
  expect(input.type).toBe('number');
  expect(input.value).toBe('');
  expect(screen.queryByText(/Difficulty Estimation:/)).toBeNull();
  fireEvent.change(input, { target: { value: '0' } });
  expect(screen.getByText('Difficulty Estimation: 0')).toBeTruthy();
  fireEvent.change(input, { target: { value: '4.5' } });
  expect(screen.getByText('Difficulty Estimation: 4.5')).toBeTruthy();
  fireEvent.change(input, { target: { value: '' } });
  expect(input.value).toBe('');
  expect(screen.queryByText(/Difficulty Estimation:/)).toBeNull();
  fireEvent.change(input, { target: { value: '8' } });
  fireEvent.contextMenu(input);
  expect(input.value).toBe('');
  expect(screen.queryByText(/Difficulty Estimation:/)).toBeNull();
});

it('preserves Difficulty Estimation on reload and accepts empty or null values', async () => {
  const board = buildInitialKanban(['Doing']);
  const fresh = newCard('difficulty', board.lists[0].id);
  expect(fresh).not.toHaveProperty('difficultyEstimation');
  board.lists[0].cards.push({ ...fresh, title: 'Estimate', difficultyEstimation: 7 });
  expect((await fromJson(toJson(board))).lists[0].cards[0].difficultyEstimation).toBe(7);
  const json = JSON.parse(toJson(board));
  json.lists[0].cards[0].difficultyEstimation = null;
  expect((await fromJson(JSON.stringify(json))).lists[0].cards[0].difficultyEstimation).toBeUndefined();
});

it('adds the work item number to the native delayed ADO hover tooltip', () => {
  render(<WorkItemReferences card={card} />);
  expect(screen.getByRole('link', { name: 'ADO Link' }).getAttribute('title')).toBe('ADO work item 123671');
});
