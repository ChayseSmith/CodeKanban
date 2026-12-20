import { createHash, randomUUID } from 'node:crypto';
export type Json = Record<string, any>;
export type Records = Record<string, string>;
export const DELETED = '{"deleted":true}';
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const canonical = (value: any): string =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]])
        )
      : item
  );
export const recordId = (kind: string, board: string, id: string) =>
  createHash('sha256').update(`${kind}\n${board}\n${id}`).digest('hex');
export function encode(board: Json): Records {
  const result: Records = {};
  const add = (kind: string, id: string, data: Json, order: number, columnId?: string) => {
    const json = canonical({ kind, boardId: board.id, order, data, ...(columnId ? { columnId } : {}) });
    if (Buffer.byteLength(json, 'utf8') > 700000)
      throw new Error('A board, column or work item exceeds the 700 KB cloud record limit.');
    const key = recordId(kind, board.id, id);
    if (result[key]) throw new Error('Duplicate cloud work item or column IDs.');
    result[key] = json;
  };
  const metadata = clone(board);
  delete metadata.columns;
  delete metadata._shared;
  add('board', board.id, metadata, 0);
  for (const [c, column] of (board.columns ?? []).entries()) {
    const data = clone(column);
    delete data.cards;
    add('column', column.id, data, c);
    for (const [i, card] of (column.cards ?? []).entries()) add('item', card.id, card, i, column.id);
  }
  return result;
}
export function decode(records: Records): Json[] {
  const values = Object.values(records)
    .map((json) => JSON.parse(json))
    .filter((record) => !record.deleted);
  for (const record of values)
    if (!['board', 'column', 'item'].includes(record.kind) || typeof record.data?.id !== 'string')
      throw new Error('Unsupported cloud record.');
  values.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.data.id.localeCompare(b.data.id));
  const boards = new Map<string, Json>(),
    columns = new Map<string, Json>();
  for (const record of values)
    if (record.kind === 'board') boards.set(record.boardId, { ...clone(record.data), columns: [] });
  for (const record of values)
    if (record.kind === 'column') {
      const board = boards.get(record.boardId);
      if (board) {
        const column = { ...clone(record.data), cards: [] };
        board.columns.push(column);
        columns.set(record.boardId + '\n' + column.id, column);
      }
    }
  for (const record of values)
    if (record.kind === 'item') columns.get(record.boardId + '\n' + record.columnId)?.cards.push(clone(record.data));
  return [...boards.values()];
}
const number = (value: any) =>
  value === undefined || value === null || value === ''
    ? undefined
    : Number.isFinite(Number(value))
      ? Number(value)
      : undefined;
const time = (value: any) =>
  typeof value === 'number' ? value : Date.parse(String(value ?? '').replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T'));
const labels = (value: any, original: Json[]) =>
  Array.isArray(value)
    ? value
    : String(value ?? '')
        .split(',')
        .map((title) => title.trim())
        .filter(Boolean)
        .map(
          (title) =>
            original.find((label) => label.title === title) ?? {
              id: 'label-' + createHash('sha256').update(title).digest('hex').slice(0, 16),
              title,
              color: '#6366f1',
            }
        );
function projectComments(card: Json, imported: Json[] = []): Json[] {
  const native: Json[] | undefined = Array.isArray(card.comments) ? card.comments : undefined;
  if (card.commentsText === undefined) return native ?? imported;
  const text = String(card.commentsText);
  const flatten = (entries: Json[]) => entries.map((entry) => entry.comment ?? '').join('\n');
  if (native && text === flatten(native)) return native;
  if (text === flatten(imported)) return imported;
  const reserved = new Set([...(native ?? []), ...imported].map((entry) => entry.id));
  const entries: Json[] = [];
  text.split(/\r?\n/).forEach((comment, index) => {
    if (!comment.trim()) return;
    const earlier = native?.[entries.length] ?? imported[entries.length];
    if (earlier?.comment === comment) {
      entries.push(earlier);
      return;
    }
    let id = 'legacy-comment-' + index;
    while (reserved.has(id)) id += '-';
    entries.push({ id, comment });
  });
  return entries;
}

export function toExtension(board: Json): Json {
  const source = clone(board.templateData ?? {});
  source.tags = Array.isArray(board.tags) ? clone(board.tags) : undefined;
  const settings = source.settings ?? { labels: [] };
  const known = settings.labels ?? [];
  const projectColumn = (column: Json) => ({
    ...clone(column.templateData ?? {}),
    id: column.id,
    title: column.name,
    color: column.color || undefined,
    tags: Array.isArray(column.tags) ? clone(column.tags) : undefined,
    cards: (column.cards ?? []).map((card: Json) => {
      const original = clone(card.templateData ?? {}),
        result: Json = {
          ...original,
          id: card.id,
          listId: column.id,
          title: card.title ?? '',
          description: card.description ?? '',
          tags: Array.isArray(card.tags) ? clone(card.tags) : undefined,
          labels: labels(card.labels, original.labels ?? known),
          checkboxes: (card.tasks ?? []).map((task: Json) => ({
            id: task.id,
            title: task.title ?? '',
            checked: !!task.done,
          })),
          comments: clone(projectComments(card, original.comments)),
        };
      for (const [native, field] of [
        ['points', 'storyPoints'],
        ['priority', 'priority'],
        ['difficulty', 'difficultyEstimation'],
        ['ado', 'adoWorkItem'],
        ['userPreference', 'userPreference'],
      ]) {
        if (Object.hasOwn(card, native)) result[field] = number(card[native]);
      }
      if (Object.hasOwn(card, 'sm')) result.smItem = card.sm || undefined;
      if (Object.hasOwn(card, 'parentId')) result.parentId = card.parentId || undefined;
      else delete result.parentId;
      for (const field of ['recurring', 'recurrenceSchedule', 'iteration', 'recurrenceNextId', 'bookmarks', 'columnHistory'])
        if (Object.hasOwn(card, field)) result[field] = clone(card[field]);
      if (Object.hasOwn(card, 'recurring') && !Object.hasOwn(card, 'recurrenceSchedule'))
        delete result.recurrenceSchedule;
      if (Object.hasOwn(card, 'due')) {
        delete result.deadline;
        delete result.dueDate;
        const at = time(card.due);
        if (Number.isFinite(at)) result.deadline = new Date(at).toISOString();
      }
      if (card.reminders)
        result.reminders = card.reminders.map((reminder: Json) => ({
          ...clone(original.reminders?.find((r: Json) => r.id === reminder.id) ?? {}),
          id: reminder.id,
          kind: reminder.kind === 'duration' ? 'duration' : 'scheduled',
          at: Number.isFinite(time(reminder.at))
            ? new Date(time(reminder.at)).toISOString()
            : String(reminder.at ?? ''),
          ...(reminder.notifiedAt ? { notifiedAt: reminder.notifiedAt } : {}),
        }));
      return result;
    }),
  });
  source.lists = (board.columns ?? []).map(projectColumn);
  source.archive ??= { lists: [], cards: [] };
  source.archive.cards = (source.archive.cards ?? []).map((item: Json) => {
    const saved = board.vscodeArchivedNative?.[item.id];
    return saved?.projectNative
      ? projectColumn({ id: item.listId, cards: [saved.card] }).cards[0]
      : item;
  });
  source.settings = settings;
  return source;
}
const cardFields = [
  'id',
  'listId',
  'title',
  'description',
  'labels',
  'tags',
  'checkboxes',
  'comments',
  'reminders',
  'storyPoints',
  'priority',
  'difficultyEstimation',
  'adoWorkItem',
  'smItem',
  'parentId',
  'userPreference',
  'recurring',
  'recurrenceSchedule',
  'iteration',
  'recurrenceNextId',
  'bookmarks',
  'columnHistory',
  'deadline',
  'dueDate',
];
const pick = (value: Json, fields: string[]) =>
  Object.fromEntries(fields.filter((field) => value[field] !== undefined).map((field) => [field, value[field]]));
function comparable(card: Json): Json {
  const result = pick(card, cardFields);
  for (const [field, fields] of [
    ['labels', ['id', 'title', 'color']],
    ['checkboxes', ['id', 'title', 'checked']],
    ['comments', ['id', 'comment', 'createdAt']],
    ['reminders', ['id', 'kind', 'at', 'notifiedAt']],
    ['bookmarks', ['id', 'uri', 'line', 'character', 'title']],
  ] as [string, string[]][])
    if (result[field]) result[field] = result[field].map((value: Json) => pick(value, fields));
  return result;
}
const archiveComparable = (value: Json) => ({
  lists: (value?.lists ?? []).map((list: Json) => pick(list, ['id', 'title'])),
  cards: (value?.cards ?? []).map(comparable),
});
export function fromExtension(source: Json, previous: Json, device: string, stamp = Date.now()): Json {
  const projection = toExtension(previous),
    projectedCards = new Map<string, Json>();
  for (const list of projection.lists) for (const card of list.cards) projectedCards.set(card.id, card);
  const board = clone(previous);
  const oldColumns = new Map<string, Json>((previous.columns ?? []).map((column: Json) => [column.id, column]));
  const oldCards = new Map<string, { card: Json; column: string }>();
  for (const column of previous.columns ?? [])
    for (const card of column.cards ?? []) oldCards.set(card.id, { card, column: column.id });
  if (Array.isArray(source.tags)) board.tags = clone(source.tags);
  board.templateData = clone(previous.templateData ?? {});
  if (
    !previous.templateData ||
    canonical(archiveComparable(source.archive)) !== canonical(archiveComparable(projection.archive))
  )
    board.templateData.archive = clone(source.archive ?? { lists: [], cards: [] });
  if (
    !previous.templateData ||
    canonical(source.settings ?? { labels: [] }) !== canonical(projection.settings ?? { labels: [] })
  )
    board.templateData.settings = {
      ...clone(previous.templateData?.settings ?? {}),
      ...clone(source.settings ?? { labels: [] }),
    };
  board.columns = (source.lists ?? []).map((list: Json) => {
    const column: Json = {
      ...clone(oldColumns.get(list.id) ?? {}),
      id: list.id,
      name: list.title,
      color: list.color ?? '',
    };
    if (
      !oldColumns.has(list.id) ||
      oldColumns.get(list.id)!.name !== list.title ||
      (oldColumns.get(list.id)!.color ?? '') !== (list.color ?? '')
    )
      column.templateData = {
        ...clone(column.templateData ?? {}),
        id: list.id,
        title: list.title,
        ...(list.color ? { color: list.color } : {}),
      };
    if (Array.isArray(list.tags)) column.tags = clone(list.tags);
    column.cards = (list.cards ?? []).map((item: Json) => {
      const prior = oldCards.get(item.id) ?? previous.vscodeArchivedNative?.[item.id];
      if (
        prior &&
        projectedCards.has(item.id) &&
        canonical(comparable(item)) === canonical(comparable(projectedCards.get(item.id)!))
      )
        return clone(prior.card);
      const previousComments = projectComments(prior?.card ?? {}, prior?.card.templateData?.comments);
      const commentsById = new Map(previousComments.map((comment) => [comment.id, comment]));
      const card: Json = {
        ...clone(prior?.card ?? {}),
        id: item.id,
        title: item.title ?? '',
        description: item.description ?? '',
        labels: (item.labels ?? []).map((label: Json) => label.title).join(', '),
        comments: (item.comments ?? []).map((comment: Json) => ({
          ...commentsById.get(comment.id),
          ...clone(comment),
        })),
        commentsText: (item.comments ?? []).map((comment: Json) => comment.comment).join('\n'),
        tasks: (item.checkboxes ?? []).map((task: Json) => ({
          ...clone(prior?.card.tasks?.find((old: Json) => old.id === task.id) ?? {}),
          id: task.id,
          title: task.title ?? '',
          done: !!task.checked,
        })),
        templateData: { ...clone(prior?.card.templateData ?? {}), ...clone(item) },
      };
      if (Array.isArray(item.tags)) card.tags = clone(item.tags);
      for (const field of cardFields) if (item[field] === undefined) delete card.templateData[field];
      for (const [native, field] of [
        ['points', 'storyPoints'],
        ['priority', 'priority'],
        ['difficulty', 'difficultyEstimation'],
        ['ado', 'adoWorkItem'],
      ])
        card[native] = item[field] === undefined ? '' : String(item[field]);
      for (const field of [
        'smItem',
        'parentId',
        'userPreference',
        'recurring',
        'recurrenceSchedule',
        'iteration',
        'recurrenceNextId',
        'bookmarks',
        'columnHistory',
      ]) {
        const native = field === 'smItem' ? 'sm' : field;
        if (item[field] === undefined) delete card[native];
        else card[native] = clone(item[field]);
      }
      const due = time(item.deadline),
        fallback = time(item.dueDate);
      card.due = Number.isFinite(due)
        ? new Date(due).toISOString()
        : Number.isFinite(fallback)
          ? new Date(fallback).toISOString()
          : '';
      card.reminders = (item.reminders ?? []).map((reminder: Json) => {
        const existing = prior?.card.reminders?.find((r: Json) => r.id === reminder.id),
          at = time(reminder.at);
        if (!Number.isFinite(at)) throw new Error('A reminder has an invalid date; fix it before migrating/saving.');
        const value = {
          ...clone(existing ?? {}),
          id: reminder.id,
          kind: reminder.kind,
          at,
          originDeviceId: existing?.originDeviceId ?? device,
          ...(reminder.notifiedAt ? { notifiedAt: reminder.notifiedAt } : {}),
        };
        if (!reminder.notifiedAt) delete value.notifiedAt;
        return value;
      });
      if (!prior) {
        card.createdAt ??= stamp;
        card.columnEnteredAt ??= stamp;
      } else if (prior.column !== list.id) card.columnEnteredAt = stamp;
      if (previous.vscodeArchivedNative?.[item.id])
        card.archiveHistory = [...(card.archiveHistory ?? []), { action: 'Restored', at: stamp }];
      return card;
    });
    return column;
  });
  const archive: Json = {};
  const projectedArchive = new Map<string, Json>(
    projection.archive.cards.map((item: Json) => [item.id, item])
  );
  for (const item of source.archive?.cards ?? []) {
    const saved = oldCards.get(item.id) ?? previous.vscodeArchivedNative?.[item.id];
    if (!saved) continue;
    archive[item.id] = clone(saved);
    if (oldCards.has(item.id)) {
      const card = archive[item.id].card;
      card.archiveHistory = [...(card.archiveHistory ?? []), { action: 'Archived', at: stamp }];
    }
    if (
      saved.projectNative &&
      canonical(comparable(item)) !== canonical(comparable(projectedArchive.get(item.id) ?? {}))
    )
      delete archive[item.id].projectNative;
  }
  if (Object.keys(archive).length) board.vscodeArchivedNative = archive;
  else delete board.vscodeArchivedNative;
  return board;
}
export function role(uid: string, id: string, metadata: Map<string, Json>): string {
  const board = metadata.get(id);
  if (!board || board.deleted) return 'none';
  if (board.ownerId === uid) return 'owner';
  for (const entry of [board, ...[...(board.ancestors ?? [])].reverse().map((parent) => metadata.get(parent))]) {
    if (!entry || entry.deleted) return 'none';
    const grant = entry.grants?.[uid];
    if (grant !== undefined) return ['read', 'write'].includes(grant) ? grant : 'none';
  }
  return 'none';
}
export type Pending = { json: string; base: string; token: string; kind?: string };
export class Replica {
  records: Records = {};
  remoteRecords: Records = {};
  pending: Record<string, Pending> = {};
  receive(incoming: Records) {
    this.remoteRecords = clone(incoming);
    for (const id of new Set([...Object.keys(this.records), ...Object.keys(incoming)]))
      if (!this.pending[id]) {
        if (incoming[id] === undefined) delete this.records[id];
        else this.records[id] = incoming[id];
      }
  }
  edit(before: Records, after: Records) {
    const changes: Records = {};
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const previous = before[id] ?? DELETED,
        next = after[id] ?? DELETED;
      if (previous !== next) {
        const current = this.records[id] ?? DELETED;
        if (current !== previous && current !== next)
          throw new Error(
            'This work item changed in the cloud. Reload before editing it again; your document has not been overwritten.'
          );
        changes[id] = next;
      }
    }
    const projected = { ...this.records, ...changes };
    const live = Object.values(projected)
      .map((value) => JSON.parse(value))
      .filter((record) => !record.deleted);
    const columns = new Set(
      live.filter((record) => record.kind === 'column').map((record) => record.boardId + '\n' + record.data.id)
    );
    for (const record of live)
      if (record.kind === 'item' && !columns.has(record.boardId + '\n' + record.columnId))
        throw new Error('A column gained a work item during this edit. Reload before deleting the column.');
    for (const [id, json] of Object.entries(changes)) {
      this.pending[id] = {
        json,
        base: this.pending[id]?.base ?? this.remoteRecords[id] ?? DELETED,
        token: randomUUID(),
        kind: JSON.parse(json).kind ?? JSON.parse(before[id] ?? DELETED).kind ?? this.pending[id]?.kind,
      };
      this.records[id] = json;
    }
  }
  acknowledged(id: string, write: Pending) {
    const pending = this.pending[id];
    if (pending?.token === write.token) delete this.pending[id];
    else if (pending && pending.base === write.base) pending.base = write.json;
    this.remoteRecords[id] = write.json;
  }
  json() {
    return clone({ records: this.records, remoteRecords: this.remoteRecords, pending: this.pending });
  }
  static read(value: Json) {
    const replica = new Replica();
    replica.records = value.records ?? {};
    replica.remoteRecords = value.remoteRecords ?? {};
    replica.pending = value.pending ?? {};
    return replica;
  }
}
