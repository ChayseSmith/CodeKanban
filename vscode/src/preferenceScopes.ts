export type PreferenceScope = { boardId: string; listIds?: string[] };
export const preferenceProgressKey = 'code-kanban.preference-progress';
export function preferenceScopeKey(scopes: PreferenceScope[]): string {
  return JSON.stringify(scopes.map((scope) => ({
    boardId: scope.boardId, listIds: scope.listIds ? [...scope.listIds].sort() : undefined,
  })).sort((a, b) => a.boardId.localeCompare(b.boardId) || JSON.stringify(a.listIds ?? []).localeCompare(JSON.stringify(b.listIds ?? []))));
}
export const crossBoardPreferenceKey = (root: string, column: string) => JSON.stringify(['cross-board-column', root, column]);

/** Recognize older cross-column sessions if the set of participating boards has changed. */
export function findPreferenceSessionKey(keys: string[], scopes: PreferenceScope[], crossKey?: string): string | undefined {
  const exact = preferenceScopeKey(scopes);
  if (crossKey && keys.includes(crossKey)) return crossKey;
  if (keys.includes(exact)) return exact;
  if (!crossKey) return undefined;
  const candidates = keys.filter((key) => {
    try {
      const old = JSON.parse(key) as PreferenceScope[];
      if (!Array.isArray(old) || old.length < 2 || old.some((scope) => !scope || typeof scope.boardId !== 'string' || !Array.isArray(scope.listIds))) return false;
      const shared = old.filter((scope) => scopes.some((current) => current.boardId === scope.boardId &&
        current.listIds?.some((id) => scope.listIds!.includes(id))));
      return shared.length > 0 && old.every((scope) => {
        const current = scopes.find((item) => item.boardId === scope.boardId);
        return !current || scope.listIds!.some((id) => current.listIds?.includes(id));
      });
    } catch { return false; }
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}
