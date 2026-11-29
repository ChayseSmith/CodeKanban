import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultBoard } from '../createDefaultBoard';
import { configuration } from './vscodeMock';

describe('complete board templates', () => {
  beforeEach(() => {
    for (const key of Object.keys(configuration)) delete configuration[key];
  });
  const template = {
    lists: [
      {
        id: 'inbox',
        title: 'Inbox',
        color: '#ff0000',
        cards: [
          {
            id: 'welcome',
            listId: 'inbox',
            title: 'Welcome',
            description: 'Template instructions',
            labels: [{ id: 'label', title: 'Example', color: '#0079bf' }],
            checkboxes: [{ id: 'check', title: 'First task', checked: false }],
            comments: [{ id: 'comment', comment: 'A template comment' }],
            dueDate: '2026-12-01T00:00:00.000Z',
          },
        ],
      },
    ],
    archive: { lists: [], cards: [] },
    settings: { labels: [{ id: 'label', title: 'Example', color: '#0079bf' }] },
  };
  it('copies the entire template including colors, cards, labels, tasks, comments and dates', async () => {
    configuration['code-kanban.default-template'] = template;
    configuration['code-kanban.default-lists'] = ['Ignored'];
    expect(await createDefaultBoard()).toEqual(template);
  });
  it('returns independent copies without changing the configured template', async () => {
    configuration['code-kanban.default-template'] = template;
    const first = await createDefaultBoard();
    first.lists[0].cards[0].title = 'Changed';
    expect((await createDefaultBoard()).lists[0].cards[0].title).toBe('Welcome');
    expect(template.lists[0].cards[0].title).toBe('Welcome');
  });
  it('rejects invalid templates rather than silently using columns', async () => {
    configuration['code-kanban.default-template'] = { lists: 'bad' };
    await expect(createDefaultBoard()).rejects.toThrow('Invalid code-kanban.default-template');
  });
  it('retains legacy columns only when the template is not configured', async () => {
    configuration['code-kanban.default-template'] = null;
    configuration['code-kanban.default-lists'] = ['Legacy'];
    expect((await createDefaultBoard()).lists.map((list) => list.title)).toEqual(['Legacy']);
  });
});
