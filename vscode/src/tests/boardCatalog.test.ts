import { describe, expect, it } from 'vitest';
import { groupedTasks, indexWorkItems, searchWorkItems, tasklessWorkItems } from '../boardCatalog';
import { buildInitialKanban } from '../buildInitialKanban';
const board = buildInitialKanban(['Active']);
board.lists[0].cards = [
  {
    id: 'card',
    listId: board.lists[0].id,
    title: 'Work 10',
    description: 'Full description',
    dueDate: undefined,
    labels: [{ id: 'label', title: 'Priority', color: '#61bd4f' }],
    comments: [{ id: 'comment', comment: 'Unicode café' }],
    checkboxes: [
      { id: 'done', title: 'Completed task', checked: true },
      { id: 'todo', title: 'Pending task', checked: false },
    ],
  },
];
const items = indexWorkItems('board-a', 'Folder A', board);
describe('cached board catalog', () => {
  it('includes zero-task and all-completed items in the same natural story order as Tasks', () => {
    const zero = { ...items[0], card: { ...items[0].card, id: 'zero', title: 'Work 2', checkboxes: [] } };
    const done = {
      ...items[0],
      card: {
        ...items[0].card,
        id: 'done',
        title: 'Work 10',
        checkboxes: [{ id: 'task', title: 'Done', checked: true }],
      },
    };
    expect(tasklessWorkItems([done, items[0], zero]).map((item) => item.card.id)).toEqual(['zero', 'done']);
    expect(items[0].card.checkboxes).toHaveLength(2);
  });

  it('searches every work item field with case insensitive AND terms', () => {
    for (const query of [
      'description',
      'priority',
      'CAFÉ',
      'pending',
      'completed',
      'folder active',
      'unicode description',
    ])
      expect(searchWorkItems(items, query)).toHaveLength(1);
    expect(searchWorkItems(items, 'missing')).toEqual([]);
    expect(searchWorkItems(items, 'priority missing')).toEqual([]);
  });
  it('groups tasks by work item title then completion without mutating board order', () => {
    const second = { ...items[0], boardId: 'board-b', card: { ...items[0].card, title: 'Work 2' } };
    const groups = groupedTasks([...items, second]);
    expect(groups.map((group) => group.item.card.title)).toEqual(['Work 2', 'Work 10']);
    expect(groups[0].tasks.map((task) => task.id)).toEqual(['todo', 'done']);
    expect(board.lists[0].cards[0].checkboxes[0].id).toBe('done');
  });
  it('includes archived work items', () => {
    const archived = indexWorkItems('board', 'Archive', {
      ...board,
      lists: [],
      archive: { lists: [{ id: board.lists[0].id, title: 'Old list' }], cards: board.lists[0].cards },
    });
    expect(archived[0].archived).toBe(true);
    expect(archived[0].listTitle).toBe('Old list');
  });
});
