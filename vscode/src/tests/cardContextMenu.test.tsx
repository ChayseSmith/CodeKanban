// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SidebarCard } from '../kanban/components/SidebarCard';
import { Card } from '../kanban/components/Card';

const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../vscode', () => ({ vscode: { postMessage } }));
const card = {
  id: 'card',
  listId: 'doing',
  title: 'Story',
  description: '',
  dueDate: undefined,
  labels: [],
  checkboxes: [],
  comments: [],
};
const settings = { showDescription: true, showLabels: true, showDueDate: true, showCheckboxCount: true };
const mount = (disabled = false) => {
  const onClick = vi.fn(),
    onEdit = vi.fn(),
    onDelete = vi.fn();
  render(
    <fieldset disabled={disabled}>
      <SidebarCard
        card={card}
        settings={settings}
        selected={false}
        accentColor="#000"
        onClick={onClick}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    </fieldset>
  );
  return { element: screen.getByLabelText('Work item Story'), onClick, onEdit, onDelete };
};
beforeEach(() => postMessage.mockClear());
afterEach(cleanup);

describe('work item context menu', () => {
  it('removes visible action buttons and opens Edit, Move and Delete on right-click', () => {
    const { element, onClick, onEdit } = mount();
    expect(screen.queryByRole('button', { name: /Edit|Delete/ })).toBeNull();
    fireEvent.contextMenu(element, { clientX: 50, clientY: 70 });
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Edit',
      'Set parent...',
      'Move to column…',
      'Move to board…',
      'Convert to task',
      'Delete',
    ]);
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('sends the existing move action directly from the card', () => {
    const { element } = mount();
    fireEvent.contextMenu(element);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to board…' }));
    expect(postMessage).toHaveBeenCalledWith({ type: 'move-work-item', listId: 'doing', cardId: 'card' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('requires confirmation before deleting and lets the user cancel', () => {
    const { element, onDelete } = mount();
    fireEvent.contextMenu(element);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.contextMenu(element);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Confirm delete Story' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
  it('supports Shift+F10, arrow navigation, and Escape with focus restored to the card', () => {
    const { element } = mount();
    element.focus();
    fireEvent.keyDown(element, { key: 'F10', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Edit' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Set parent...' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(element);
  });
  it('dismisses on outside click and keeps the menu within the viewport', () => {
    const { element } = mount();
    fireEvent.contextMenu(element, { clientX: 10000, clientY: 10000 });
    const menu = screen.getByRole('menu');
    expect(parseInt(menu.style.left, 10)).toBeLessThan(window.innerWidth);
    expect(parseInt(menu.style.top, 10)).toBeLessThan(window.innerHeight);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('blocks context actions while the board is disabled for navigation', () => {
    const { element } = mount(true);
    fireEvent.contextMenu(element);
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('offers the same menu on full-board cards and Edit opens their editor', () => {
    const Location = () => <output>{useLocation().pathname}</output>;
    render(
      <MemoryRouter>
        <Card card={card} />
        <Location />
      </MemoryRouter>
    );
    fireEvent.contextMenu(screen.getByLabelText('Work item Story'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to board…' }));
    expect(postMessage).toHaveBeenCalledWith({ type: 'move-work-item', listId: 'doing', cardId: 'card' });
    fireEvent.contextMenu(screen.getByLabelText('Work item Story'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByRole('status').textContent).toBe('/list/doing/card/card');
  });
});
