import {
  type Decoder,
  number,
  object,
  string,
  optional,
  array,
  boolean,
  union,
  constant,
} from '@mojotech/json-type-validation';
import { uuid } from '../utils';

export type ResourceTag = { id: string; name: string; description: string; color: string; updatedAt: number };

export type Kanban = {
  tags?: ResourceTag[];
  lists: List[];
  archive: { lists: Array<Pick<List, 'id' | 'title'>>; cards: Card[] };
  settings: Settings;
};

export type Settings = {
  skipDefaultLayoutPrompt?: boolean;
  labels: Label[];
};

export type List = {
  tags?: ResourceTag[];
  id: string;
  title: string;
  color?: string;
  cards: Card[];
};

export type ArchiveList = Pick<List, 'id' | 'title'>;

export type Card = {
  tags?: ResourceTag[];
  id: string;
  listId: string;
  title: string;
  description: string;
  dueDate: Date | undefined;
  deadline?: string;
  recurring?: boolean;
  recurrenceSchedule?: { unit: string; interval: number; anchor: number; zone: string; days: number[] };
  iteration?: number;
  recurrenceNextId?: string;
  labels: Label[];
  checkboxes: CheckBox[];
  comments: Comment[];
  reminders?: Reminder[];
  storyPoints?: number;
  priority?: number;
  userPreference?: number;
  difficultyEstimation?: number;
  adoWorkItem?: number;
  smItem?: string;
  parentId?: string;
  bookmarks?: Bookmark[];
  columnHistory?: ColumnHistoryEntry[];
};

export type Bookmark = { id: string; uri: string; line: number; character: number; title?: string };

export type ColumnHistoryEntry = {
  at: string;
  fromColumnId: string;
  fromColumnTitle: string;
  toColumnId: string;
  toColumnTitle: string;
  fromBoard?: string;
  toBoard?: string;
};

export function recordColumnMove(
  card: Card,
  from: Pick<List, 'id' | 'title'>,
  to: Pick<List, 'id' | 'title'>,
  boards?: { fromBoard: string; toBoard: string }
): Card {
  if (from.id === to.id && (!boards || boards.fromBoard === boards.toBoard)) return card;
  return {
    ...card,
    columnHistory: [
      ...(card.columnHistory ?? []),
      {
        at: new Date().toISOString(),
        fromColumnId: from.id,
        fromColumnTitle: from.title,
        toColumnId: to.id,
        toColumnTitle: to.title,
        ...boards,
      },
    ].slice(-10),
  };
}

export type Reminder = {
  id: string;
  kind: 'duration' | 'scheduled';
  at: string;
  notifiedAt?: string;
};

export type Label = {
  id: string;
  title: string;
  color: Color;
};

export type CheckBox = {
  id: string;
  title: string;
  checked: boolean;
};

export type Comment = {
  id: string;
  comment: string;
  createdAt?: number;
};

export const colors: ReadonlyArray<`#${string}`> = [
  '#61bd4f',
  '#f2d600',
  '#ff9f1a',
  '#eb5a46',
  '#c377e0',
  '#0079bf',
  '#00c2e0',
  '#51e898',
  '#ff78cb',
  '#344563',
] as const;

export type Color = (typeof colors)[number];

export const newCard = (id: string, listId: string) => {
  return {
    id,
    listId,
    title: '',
    storyPoints: 2,
    priority: 2,
    description: '',
    dueDate: undefined,
    labels: [],
    checkboxes: [],
    comments: [],
  };
};

export const addList = (lists: List[], list: List): List[] => {
  if (!list.title) {
    return lists;
  }

  return [...lists, list];
};

export const updateList = (lists: List[], list: List): List[] => {
  if (!list.title) {
    return lists;
  }

  return lists.map((l) => (l.id === list.id ? list : l));
};

export const moveList = (lists: List[], fromListId: number, toListId: number): List[] => {
  const list = lists[fromListId];
  const newLists = lists.filter((l) => l.id !== list.id);
  return insert(newLists, toListId, list);
};

export const removeArchivedList = (archivedLists: ArchiveList[], listId: string): ArchiveList[] =>
  archivedLists.filter((l) => l.id !== listId);

export const archiveList = (kanban: Kanban, list: List): Kanban => {
  return {
    ...kanban,
    archive: {
      lists: [...kanban.archive.lists, list],
      cards: [...kanban.archive.cards, ...list.cards],
    },
    lists: kanban.lists.filter((l) => l.id !== list.id),
  };
};

export const archiveAllCardInList = (kanban: Kanban, list: List): Kanban => {
  return {
    ...kanban,
    archive: {
      ...kanban.archive,
      cards: [...kanban.archive.cards, ...list.cards],
    },
    lists: kanban.lists.map((l) => (l.id === list.id ? { ...l, cards: [] } : l)),
  };
};

export const restoreList = (kanban: Kanban, list: List): Kanban => {
  return {
    ...kanban,
    archive: {
      lists: kanban.archive.lists.filter((l) => l.id !== list.id),
      cards: kanban.archive.cards.filter((c) => c.listId !== list.id),
    },
    lists: [
      ...kanban.lists,
      {
        ...list,
        cards: kanban.archive.cards.filter((c) => c.listId === list.id),
      },
    ],
  };
};

/** Create a successor once for each newly completed recurring item, retaining completed originals. */
export function spawnRecurringIterations(lists: List[], completedIds: Set<string>, archivedCards: Card[] = []): List[] {
  if (lists.length < 2 || !completedIds.size) return lists;
  const completed = lists[lists.length - 1].cards.filter(
    (card) => completedIds.has(card.id) && card.recurring && !card.recurrenceSchedule && !card.recurrenceNextId
  );
  if (!completed.length) return lists;
  const all = [...lists.flatMap((list) => list.cards), ...archivedCards];
  const byId = new Map(all.map((card) => [card.id, card]));
  const candidates = new Set(completed.map((card) => card.id));
  // A completed recurring ancestor recreates its entire family; avoid recreating a child twice in a bulk move.
  const roots = completed.filter((card) => {
    const visited = new Set([card.id]);
    let parent = card.parentId;
    while (parent && !visited.has(parent)) {
      if (candidates.has(parent)) return false;
      visited.add(parent);
      parent = byId.get(parent)?.parentId;
    }
    return true;
  });
  const children = new Map<string, Card[]>();
  for (const card of all)
    if (card.parentId) children.set(card.parentId, [...(children.get(card.parentId) ?? []), card]);
  const successors: Card[] = [];
  const nextIds = new Map<string, string>();
  for (const root of roots) {
    const family = [root];
    const ids = new Map([[root.id, uuid()]]);
    for (let index = 0; index < family.length; index++) {
      for (const child of children.get(family[index].id) ?? []) {
        if (ids.has(child.id)) continue;
        ids.set(child.id, uuid());
        family.push(child);
      }
    }
    for (const original of family) {
      const id = ids.get(original.id)!;
      successors.push({
        ...original,
        id,
        listId: lists[0].id,
        parentId: ids.get(original.parentId ?? '') ?? original.parentId,
        iteration: (original.iteration ?? 0) + 1,
        recurrenceNextId: undefined,
        labels: original.labels.map((label) => ({ ...label })),
        checkboxes: original.checkboxes.map((task) => ({ ...task, id: uuid(), checked: false })),
        comments: original.comments.map((comment) => ({ ...comment, id: uuid() })),
        reminders: original.reminders?.map((reminder) => ({ ...reminder, id: uuid() })),
        bookmarks: original.bookmarks?.map((bookmark) => ({ ...bookmark, id: uuid() })),
        columnHistory: original.columnHistory?.map((entry) => ({ ...entry })),
      });
      if (candidates.has(original.id)) nextIds.set(original.id, id);
    }
  }
  return lists.map((list, index) => ({
    ...list,
    cards: [
      ...list.cards.map((card) =>
        nextIds.has(card.id)
          ? { ...card, iteration: card.iteration ?? 0, recurrenceNextId: nextIds.get(card.id) }
          : card
      ),
      ...(index === 0 ? successors : []),
    ],
  }));
}

export const moveAllCardsToList = (lists: List[], fromList: List, toList: List, archivedCards: Card[] = []): List[] => {
  if (fromList.id === toList.id) return lists;
  const updated = lists.map((l) =>
    l.id === toList.id
      ? {
          ...l,
          cards: [
            ...l.cards,
            ...fromList.cards.map((c) => ({ ...recordColumnMove(c, fromList, toList), listId: toList.id })),
          ],
        }
      : l.id === fromList.id
        ? { ...fromList, cards: [] }
        : l
  );
  return spawnRecurringIterations(
    updated,
    toList.id === lists[lists.length - 1]?.id ? new Set(fromList.cards.map((card) => card.id)) : new Set(),
    archivedCards
  );
};

export const addCards = (lists: List[], list: List, cards: Card[]): List[] => {
  const addCards = cards.filter((c) => c.title);

  if (addCards.length === 0) {
    return lists;
  }

  return updateList(lists, { ...list, cards: [...list.cards, ...cards] });
};

export const updateCard = (lists: List[], list: List, card: Card): List[] => {
  if (!card.title) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: list.cards.map((c) => (c.id === card.id ? card : c)),
        }
      : l
  );
};

export const deleteCard = (archiveCards: Card[], card: Card): Card[] => {
  return archiveCards.filter((c) => c.id !== card.id);
};

export const deleteActiveCard = (lists: List[], listId: string, cardId: string): List[] => {
  return lists.map((list) =>
    list.id === listId ? { ...list, cards: list.cards.filter((card) => card.id !== cardId) } : list
  );
};

export const copyCard = (lists: List[], card: Card): List[] => {
  return lists.map((l) =>
    l.id === card.listId
      ? {
          ...l,
          cards: [
            ...l.cards,
            { ...card, id: uuid(), reminders: undefined, columnHistory: undefined, recurrenceNextId: undefined },
          ],
        }
      : l
  );
};

export const moveCardAcrossList = (
  lists: List[],
  fromListId: string,
  fromCardIndex: number,
  toListId: string,
  toCardIndex: number,
  archivedCards: Card[] = []
): List[] => {
  const fromList = lists.find((l) => l.id === fromListId);
  const fromCard = fromList?.cards[fromCardIndex];
  const toList = lists.find((l) => l.id === toListId);

  if (!fromList || !toList || !fromCard) {
    return lists;
  }

  if (fromList.id === toList.id) return moveCard(lists, fromList.id, fromCardIndex, toCardIndex);
  const fromCards = fromList.cards?.filter((_, i) => i !== fromCardIndex);
  const toCards = insert(toList.cards, toCardIndex, {
    ...recordColumnMove(fromCard, fromList, toList),
    listId: toList.id,
  });

  const updated = lists.map((l) =>
    l.id === fromList.id ? { ...fromList, cards: fromCards } : l.id === toList.id ? { ...toList, cards: toCards } : l
  );
  return spawnRecurringIterations(
    updated,
    toList.id === lists[lists.length - 1]?.id ? new Set([fromCard.id]) : new Set(),
    archivedCards
  );
};

export const moveCard = (lists: List[], listId: string, fromCardIndex: number, toCardIndex: number): List[] => {
  const list = lists.find((l) => l.id === listId);
  const fromCard = list?.cards[fromCardIndex];

  if (!list || !fromCard) {
    return lists;
  }

  const movedCards = list?.cards?.filter((_, i) => i !== fromCardIndex);

  return lists.map((l) => (l.id === list.id ? { ...list, cards: insert(movedCards, toCardIndex, fromCard) } : l));
};

export const archiveCard = (kanban: Kanban, list: List, card: Card): Kanban => {
  return {
    ...kanban,
    archive: { ...kanban.archive, cards: [...kanban.archive.cards, card] },
    lists: kanban.lists.map((l) =>
      l.id === list.id ? { ...list, cards: l.cards.filter((c) => c.id !== card.id) } : l
    ),
  };
};

export const restoreCard = (kanban: Kanban, card: Card): Kanban => {
  const destination = kanban.lists.find((list) => list.id === card.listId) ?? kanban.lists[0];
  if (!destination) return kanban;
  return {
    ...kanban,
    archive: {
      ...kanban.archive,
      cards: kanban.archive.cards.filter((a) => a.id !== card.id),
    },
    lists: kanban.lists.map((list) =>
      list.id === destination.id ? { ...list, cards: [...list.cards, { ...card, listId: destination.id }] } : list
    ),
  };
};

export const addCheckBox = (lists: List[], list: List, card: Card, checkbox: CheckBox): List[] => {
  if (!checkbox.title) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  checkboxes: [...card.checkboxes, checkbox],
                }
              : c
          ),
        }
      : l
  );
};

export const updateCheckBox = (lists: List[], list: List, card: Card, checkbox: CheckBox): List[] => {
  if (!checkbox.title) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  checkboxes: card.checkboxes.map((check) => (check.id === checkbox.id ? checkbox : check)),
                }
              : c
          ),
        }
      : l
  );
};

export const convertTaskToWorkItem = (lists: List[], cardId: string, taskId: string): List[] => {
  const owners = lists.flatMap((list) => list.cards).filter((card) => card.id === cardId);
  const task = owners.length === 1 ? owners[0].checkboxes.find((task) => task.id === taskId) : undefined;
  const target = task?.checked ? lists[lists.length - 1] : lists[0];
  if (!target || !task) return lists;
  const card = { ...newCard(uuid(), target.id), title: task.title, parentId: cardId };
  return lists.map((list) => ({
    ...list,
    cards: [
      ...list.cards.map((owner) =>
        owner.id === cardId ? { ...owner, checkboxes: owner.checkboxes.filter((task) => task.id !== taskId) } : owner
      ),
      ...(list.id === target.id ? [card] : []),
    ],
  }));
};

export const deleteCheckBox = (lists: List[], list: List, card: Card, id: string): List[] => {
  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  checkboxes: card.checkboxes.filter((check) => check.id !== id),
                }
              : c
          ),
        }
      : l
  );
};

export const moveCheckBox = (
  lists: List[],
  listId: string,
  cardId: string,
  fromCheckboxIndex: number,
  toCheckboxIndex: number
): List[] => {
  const list = lists.find((l) => l.id === listId);
  const card = list?.cards.find((c) => c.id === cardId);
  const checkbox = card?.checkboxes[fromCheckboxIndex];
  const movedCheckBox = card?.checkboxes.filter((_, i) => i !== fromCheckboxIndex);

  if (!list || !card || !checkbox || !movedCheckBox) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  checkboxes: insert(movedCheckBox, toCheckboxIndex, checkbox),
                }
              : c
          ),
        }
      : l
  );
};

export const addLabel = (lists: List[], list: List, card: Card, label: Label): List[] => {
  if (!label.title) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  labels: [...card.labels, label],
                }
              : c
          ),
        }
      : l
  );
};

export const updateLabel = (lists: List[], list: List, card: Card, label: Label): List[] => {
  if (!label.title) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  labels: card.labels.map((l) => (l.id === label.id ? label : l)),
                }
              : c
          ),
        }
      : l
  );
};

export const deleteLabel = (lists: List[], list: List, card: Card, id: string): List[] => {
  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  labels: card.labels.filter((l) => l.id !== id),
                }
              : c
          ),
        }
      : l
  );
};

export const addComments = (lists: List[], list: List, card: Card, comment: Comment): List[] => {
  if (!comment.comment) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  comments: [...card.comments, comment],
                }
              : c
          ),
        }
      : l
  );
};

export const updateComments = (lists: List[], list: List, card: Card, comment: Comment): List[] => {
  if (!comment.comment) {
    return lists;
  }

  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  comments: c.comments.map((cc) => (cc.id === comment.id ? comment : cc)),
                }
              : c
          ),
        }
      : l
  );
};

export const deleteComments = (lists: List[], list: List, card: Card, id: string): List[] => {
  return lists.map((l) =>
    l.id === list.id
      ? {
          ...list,
          cards: l.cards.map((c) =>
            card.id === c.id
              ? {
                  ...card,
                  comments: c.comments.filter((cc) => cc.id !== id),
                }
              : c
          ),
        }
      : l
  );
};

export const sortListCards = (lists: List[], listId: string, sortOrder: 'titleAsc' | 'titleDesc'): List[] => {
  return lists.map((l) =>
    l.id === listId
      ? {
          ...l,
          cards: [...l.cards].sort((a, b) =>
            sortOrder === 'titleAsc' ? a.title.localeCompare(b.title) : b.title.localeCompare(a.title)
          ),
        }
      : l
  );
};

export const toJson = (kanban: Kanban) => {
  return JSON.stringify(kanban, null, 2);
};

export const fromJson = async (json: string): Promise<Kanban> => {
  return kanbanDecoder.runPromise(JSON.parse(json));
};

const colorDecoder: Decoder<Color> = union(
  constant('#ff78cb'),
  constant('#344563'),
  union(
    constant('#61bd4f'),
    constant('#f2d600'),
    constant('#ff9f1a'),
    constant('#eb5a46'),
    constant('#c377e0'),
    constant('#0079bf'),
    constant('#00c2e0'),
    constant('#51e898')
  ),
  string().map((color) => {
    if (!/^#[\da-fA-F]{6}$/.test(color)) {
      throw new Error(`Invalid color format: ${color}. Expected hex color like #rrggbb.`);
    }

    return color as Color;
  })
);

const labelDecoder: Decoder<Label> = object({
  id: string(),
  title: string(),
  color: colorDecoder,
});

const checkboxDecoder: Decoder<CheckBox> = object({
  id: string(),
  title: string(),
  checked: boolean(),
});

const commentDecoder: Decoder<Comment> = object({
  id: string(),
  comment: string(),
  createdAt: optional(number()),
});

const resourceTagsDecoder = optional(
  array(object({ id: string(), name: string(), description: string(), color: string(), updatedAt: number() }))
);

const cardDecoder: Decoder<Card> = object({
  tags: resourceTagsDecoder,
  storyPoints: optional(number()),
  priority: optional(number()),
  difficultyEstimation: optional(union(number(), constant(null)).map((value) => value ?? undefined)),
  adoWorkItem: optional(number()),
  smItem: optional(string()),
  parentId: optional(string()),
  columnHistory: optional(
    array(
      object({
        at: string(),
        fromColumnId: string(),
        fromColumnTitle: string(),
        toColumnId: string(),
        toColumnTitle: string(),
        fromBoard: optional(string()),
        toBoard: optional(string()),
      })
    )
  ),
  id: string(),
  listId: string(),
  title: string(),
  description: string(),
  recurring: optional(boolean()),
  recurrenceSchedule: optional(object({ unit: string(), interval: number(), anchor: number(), zone: string(), days: array(number()) })),
  iteration: optional(number()),
  recurrenceNextId: optional(string()),
  userPreference: optional(number()),
  bookmarks: optional(array(object({ id: string(), uri: string(), line: number(), character: number(), title: optional(string()) }))),
  deadline: optional(union(string(), constant(null)).map((value) => value || undefined)),
  dueDate: optional(string().map((x) => new Date(Date.parse(x)))),
  labels: array(labelDecoder),
  checkboxes: array(checkboxDecoder),
  comments: array(commentDecoder),
  reminders: optional(
    array(
      object({
        id: string(),
        kind: union(constant('duration'), constant('scheduled')),
        at: string(),
        notifiedAt: optional(string()),
      })
    )
  ),
});

const listDecoder: Decoder<List> = object({
  tags: resourceTagsDecoder,
  id: string(),
  title: string(),
  color: optional(string()),
  cards: array(cardDecoder),
});

const archiveListDecoder: Decoder<ArchiveList> = object({
  id: string(),
  title: string(),
});

const settingsDecoder: Decoder<Settings> = object({
  skipDefaultLayoutPrompt: optional(boolean()),
  labels: array(labelDecoder),
});

const kanbanDecoder: Decoder<Kanban> = object({
  tags: resourceTagsDecoder,
  lists: array(listDecoder),
  archive: object({
    lists: array(archiveListDecoder),
    cards: array(cardDecoder),
  }),
  settings: settingsDecoder,
});

const insert = <T>(arr: T[], index: number, newItem: T) => [...arr.slice(0, index), newItem, ...arr.slice(index)];
