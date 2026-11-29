import { type AuditEntry, type AuditState } from './auditHistory';
type State = {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
};
type Manifest = {
  entries: Array<{
    id: string;
    at: string;
    boardId: string;
    previousBoardId?: string;
    cardId?: string;
    fingerprint?: string;
  }>;
  migrated: boolean;
};
const key = 'code-kanban.audit-journal';
const entryKey = (id: string) => `${key}.entry.${id}`;
/** Keep only lightweight IDs/timestamps resident until Audit History is opened. */
export class AuditJournal {
  private manifest: Manifest;
  loadedEntries: AuditEntry[] | undefined;
  loadedBoardId: string | undefined;
  private inScope(entry: { boardId: string; previousBoardId?: string }): boolean {
    return (
      this.loadedBoardId === undefined ||
      entry.boardId === this.loadedBoardId ||
      entry.previousBoardId === this.loadedBoardId
    );
  }
  private withOwner(entry: AuditEntry): AuditEntry {
    let ownerBoardId = entry.boardId;
    for (const event of this.manifest.entries) {
      if (event.at >= entry.at && event.cardId === entry.card?.id && event.previousBoardId === ownerBoardId)
        ownerBoardId = event.boardId;
    }
    return { ...entry, ownerBoardId };
  }
  constructor(private readonly state: State) {
    this.manifest = state.get<Manifest>(key) ?? { entries: [], migrated: false };
  }
  async append(entries: AuditEntry[], requestedLimit: number, preferIncoming = false) {
    const limit = Number.isSafeInteger(requestedLimit) && requestedLimit >= 1 ? requestedLimit : 1000;
    const byId = new Map(this.manifest.entries.map((entry) => [entry.id, entry]));
    const fingerprints = new Map(
      this.manifest.entries.filter((entry) => entry.fingerprint).map((entry) => [entry.fingerprint!, entry.id])
    );
    const accepted: AuditEntry[] = [];
    for (const entry of entries) {
      const { id, at, boardId, previousBoardId, card } = entry;
      const fingerprint = JSON.stringify([at, boardId, card?.id, entry.action, entry.column]);
      const duplicate = fingerprints.get(fingerprint);
      if (duplicate && duplicate !== id) {
        if (!preferIncoming) continue;
        byId.delete(duplicate);
      }
      fingerprints.set(fingerprint, id);
      byId.set(id, { id, at, boardId, previousBoardId, cardId: card?.id, fingerprint });
      accepted.push(entry);
    }
    const retained = [...byId.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-limit);
    if (!accepted.length && JSON.stringify(retained) === JSON.stringify(this.manifest.entries)) return;
    const ids = new Set(retained.map((entry) => entry.id));
    for (const entry of accepted) if (ids.has(entry.id)) await this.state.update(entryKey(entry.id), entry);
    for (const entry of this.manifest.entries)
      if (!ids.has(entry.id)) await this.state.update(entryKey(entry.id), undefined);
    this.manifest = { ...this.manifest, entries: retained };
    await this.state.update(key, this.manifest);
    if (this.loadedEntries) {
      const values = new Map(this.loadedEntries.map((entry) => [entry.id, entry]));
      accepted.forEach((entry) => values.set(entry.id, entry));
      this.loadedEntries = retained
        .filter((entry) => this.inScope(entry))
        .flatMap(({ id }) => (values.has(id) ? [this.withOwner(values.get(id)!)] : []));
    }
  }
  async load(limit: number, boardId?: string): Promise<AuditEntry[]> {
    this.loadedBoardId = boardId;
    if (!this.manifest.migrated) {
      // Legacy history is read only when the user opens Audit History.
      const legacy = this.state.get<AuditState>('code-kanban.audit-history');
      await this.append(legacy?.entries ?? [], limit, true);
      this.manifest.migrated = true;
      await this.state.update(key, this.manifest);
      await this.state.update('code-kanban.audit-history', undefined);
    } else await this.append([], limit);
    this.loadedEntries = this.manifest.entries
      .filter((entry) => this.inScope(entry))
      .flatMap(({ id }) => {
        const entry = this.state.get<AuditEntry>(entryKey(id));
        return entry ? [this.withOwner(entry)] : [];
      });
    return this.loadedEntries;
  }
}
