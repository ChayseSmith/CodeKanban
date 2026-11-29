import * as vscode from 'vscode';
import { fromJson, type Kanban } from './kanban/models/kanban';
import { preferenceScopeKey, preferenceProgressKey, findPreferenceSessionKey, type PreferenceScope } from './preferenceScopes';
export type { PreferenceScope } from './preferenceScopes';

type Item = { boardId: string; listId: string; cardId: string; title: string; column: string; rank: number };
type Compare = (a: Item, b: Item) => Promise<Item | undefined>;
class Cancelled extends Error {}
class Undo extends Error {}

async function merge(left: Item[], right: Item[], compare: Compare): Promise<Item[]> {
  const result: Item[] = [];
  let a = 0,
    b = 0;
  while (a < left.length && b < right.length) {
    const winner = await compare(left[a], right[b]);
    if (!winner) throw new Cancelled();
    if (winner === left[a]) result.push(left[a++]);
    else result.push(right[b++]);
  }
  return [...result, ...left.slice(a), ...right.slice(b)];
}
async function mergeSort(items: Item[], compare: Compare): Promise<Item[]> {
  let runs = items.map((item) => [item]);
  while (runs.length > 1) {
    const next: Item[][] = [];
    for (let i = 0; i < runs.length; i += 2)
      next.push(i + 1 < runs.length ? await merge(runs[i], runs[i + 1], compare) : runs[i]);
    runs = next;
  }
  return runs[0] ?? [];
}
export async function rankPreferences(items: Item[], compare: Compare, additions: Item[][] = []): Promise<Map<Item, number> | undefined> {
  try {
    const ranked = items.filter((item) => item.rank > 0).sort((a, b) => a.rank - b.rank);
    const groups: Item[] = [];
    for (let i = 0; i < ranked.length; ) {
      let end = i + 1;
      while (end < ranked.length && ranked[end].rank === ranked[i].rank) end++;
      groups.push(...(await mergeSort(ranked.slice(i, end), compare)));
      i = end;
    }
    const unranked = await mergeSort(
      items.filter((item) => item.rank === 0),
      compare
    );
    let ordered =
      groups.length && unranked.length ? await merge(groups, unranked, compare) : [...groups, ...unranked];
    for (const batch of additions) {
      const sorted = await mergeSort(batch, compare);
      ordered = ordered.length && sorted.length ? await merge(ordered, sorted, compare) : [...ordered, ...sorted];
    }
    const result = new Map<Item, number>();
    let next = ranked.length ? ranked[0].rank : 1;
    for (const item of ordered) {
      const rank = Math.max(next, item.rank);
      result.set(item, rank);
      next = rank + 1;
    }
    return result;
  } catch (error) {
    if (error instanceof Cancelled) return undefined;
    throw error;
  }
}
type Decision = { a: string; b: string; winner: string };
type Progress = { signature: string; answers?: string[]; additions?: Item[][]; decisions?: Decision[]; tokens?: string[][] };
const itemKey = (item: Item) => JSON.stringify([item.boardId, item.listId, item.cardId]);

export async function runUserPreference(
  scopes: PreferenceScope[], clear: boolean, state: vscode.Memento, sessionKey?: string
): Promise<boolean> {
  const legacyKey = preferenceScopeKey(scopes);
  const key = sessionKey ?? legacyKey;
  const allProgress = state.get<Record<string, Progress>>(preferenceProgressKey) ?? {};
  const savedKey = findPreferenceSessionKey(Object.keys(allProgress), scopes, sessionKey);
  const saveProgress = async (progress?: Progress) => {
    const current = { ...(state.get<Record<string, Progress>>(preferenceProgressKey) ?? {}) };
    if (progress) current[key] = progress;
    else delete current[key];
    await state.update(preferenceProgressKey, current);
  };
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const openDocument = (uri: vscode.Uri) => vscode.workspace.textDocuments.find((document) =>
    document.uri.toString() === uri.toString()
  );
  const ensureUnchanged = async (uri: vscode.Uri, text: string) => {
    const document = openDocument(uri);
    if (document?.isDirty)
      throw new Error(`The board has unsaved changes: ${uri.fsPath}. Save or close it before updating preferences.`);
    if ((document && document.getText() !== text) || decoder.decode(await vscode.workspace.fs.readFile(uri)) !== text)
      throw new Error(`The board changed during comparison: ${uri.fsPath}. Resume user preference to retry.`);
  };
  const snapshots = await Promise.all(
    scopes.map(async (scope) => {
      const uri = vscode.Uri.parse(scope.boardId);
      const text = decoder.decode(await vscode.workspace.fs.readFile(uri));
      await ensureUnchanged(uri, text);
      await fromJson(text);
      return { scope, uri, text, board: JSON.parse(text) as Kanban };
    })
  );
  const items: Item[] = snapshots.flatMap(({ scope, board }) =>
    board.lists
      .filter((list) => !scope.listIds || scope.listIds.includes(list.id))
      .flatMap((list) =>
        list.cards.map((card) => ({
          boardId: scope.boardId,
          listId: list.id,
          cardId: card.id,
          title: card.title,
          column: list.title,
          rank: Number.isSafeInteger(card.userPreference) && (card.userPreference ?? 0) > 0 ? card.userPreference! : 0,
        }))
      )
  );
  if (!items.length) {
    await vscode.window.showInformationMessage('No active work items in this scope.');
    return false;
  }
  const saved = savedKey ? allProgress[savedKey] : undefined;
  let initial: Item[] = items;
  let additions: Item[][] = [];
  let tokens: string[][] = [items.map(itemKey)];
  let decisions: Decision[] = [];
  if (saved) {
    try {
      const original = JSON.parse(saved.signature) as Item[];
      if (!Array.isArray(original)) throw new Error('Invalid preference session');
      const batches = [original, ...(saved.additions ?? [])];
      const oldTokens = saved.tokens ?? batches.map((batch) => batch.map(itemKey));
      if (saved.decisions) decisions = [...saved.decisions];
      else if (saved.answers?.length) {
        let answer = 0;
        const legacyTokens = new Map(batches.flatMap((batch, index) => batch.map((item, i) => [item, oldTokens[index][i]] as const)));
        await rankPreferences(original, async (a, b) => {
          const choice = saved.answers?.[answer++];
          if (choice !== 'a' && choice !== 'b') return undefined;
          const aToken = legacyTokens.get(a)!;
          const bToken = legacyTokens.get(b)!;
          decisions.push({ a: aToken, b: bToken, winner: choice === 'a' ? aToken : bToken });
          return choice === 'a' ? a : b;
        }, batches.slice(1));
      }
      const unused = new Set(items);
      const savedItems = batches.flat();
      const oldCounts = new Map<string, number>();
      const newCounts = new Map<string, number>();
      for (const item of savedItems) oldCounts.set(item.cardId, (oldCounts.get(item.cardId) ?? 0) + 1);
      for (const item of items) newCounts.set(item.cardId, (newCounts.get(item.cardId) ?? 0) + 1);
      const currentBatches: Item[][] = [];
      const currentTokens: string[][] = [];
      const removedRanks: number[] = [];
      batches.forEach((batch, group) => {
        const mapped: Item[] = [];
        const mappedTokens: string[] = [];
        batch.forEach((old, index) => {
          const found = [...unused].find((item) => itemKey(item) === itemKey(old)) ??
            (oldCounts.get(old.cardId) === 1 && newCounts.get(old.cardId) === 1
              ? [...unused].find((item) => item.cardId === old.cardId) : undefined);
          if (!found) {
            if (group === 0 && old.rank > 0) removedRanks.push(old.rank);
            return;
          }
          unused.delete(found);
          // Preserve the original ranking constraints during this session.
          found.rank = old.rank;
          mapped.push(found);
          mappedTokens.push(oldTokens[group][index]);
        });
        currentBatches.push(mapped);
        currentTokens.push(mappedTokens);
      });
      initial = currentBatches[0];
      const remainingRanks = new Set(initial.map((item) => item.rank));
      const gaps = [...new Set(removedRanks)].filter((rank) => !remainingRanks.has(rank));
      for (const item of initial)
        if (item.rank > 0) item.rank = Math.max(1, item.rank - gaps.filter((rank) => rank < item.rank).length);
      additions = currentBatches.slice(1);
      tokens = currentTokens;
      if (unused.size) {
        const added = [...unused];
        for (const item of added) item.rank = 0;
        additions.push(added);
        const usedTokens = new Set([...oldTokens.flat(), ...tokens.flat(), ...decisions.flatMap((decision) => [decision.a, decision.b])]);
        tokens.push(added.map((item) => {
          let token = itemKey(item);
          while (usedTokens.has(token)) token += '#';
          usedTokens.add(token);
          return token;
        }));
      }
    } catch {
      initial = items;
      additions = [];
      tokens = [items.map(itemKey)];
      decisions = [];
    }
  }
  const tokenByItem = new Map([initial, ...additions].flatMap((batch, group) =>
    batch.map((item, index) => [item, tokens[group][index]] as const)));
  const progress: Progress = { signature: JSON.stringify(initial), additions, tokens, decisions };
  if (!clear) {
    await saveProgress(progress);
    if (sessionKey && savedKey && savedKey !== key) {
      const current = { ...(state.get<Record<string, Progress>>(preferenceProgressKey) ?? {}) };
      delete current[savedKey];
      await state.update(preferenceProgressKey, current);
    }
  }
  let ranks: Map<Item, number> | undefined;
  if (clear) ranks = new Map(items.map((item) => [item, 0]));
  else {
    while (true) {
      const used = new Set<number>();
      try {
        ranks = await rankPreferences(initial, async (a, b) => {
          const aToken = tokenByItem.get(a)!;
          const bToken = tokenByItem.get(b)!;
          const index = decisions.findIndex((decision, i) => !used.has(i) &&
            ((decision.a === aToken && decision.b === bToken) || (decision.a === bToken && decision.b === aToken)));
          if (index >= 0) {
            used.add(index);
            return decisions[index].winner === aToken ? a : b;
          }
          const reaches = (start: string, target: string) => {
            const pending = [start];
            const visited = new Set<string>();
            while (pending.length) {
              const token = pending.pop()!;
              if (token === target) return true;
              if (visited.has(token)) continue;
              visited.add(token);
              for (const decision of decisions)
                if (decision.winner === token) pending.push(decision.a === token ? decision.b : decision.a);
            }
            return false;
          };
          const aBeforeB = reaches(aToken, bToken);
          const bBeforeA = reaches(bToken, aToken);
          if (aBeforeB !== bBeforeA) return aBeforeB ? a : b;
          const choice = await vscode.window.showQuickPick([
            ...[a, b].map((item) => ({
              label: item.title || '(Untitled work item)', description: item.column,
              detail: vscode.Uri.parse(item.boardId).fsPath, item, action: 'choose',
            })),
            ...(decisions.length ? [{ label: 'Undo', description: 'Revert the previous selection', item: undefined, action: 'undo' }] : []),
            { label: 'Cancel', description: 'Discard this preference session', item: undefined, action: 'cancel' },
          ], { title: 'User Preference', placeHolder: 'Which work item do you prefer?' });
          if (!choice) return undefined;
          if (choice.action === 'undo') throw new Undo();
          if (choice.action === 'cancel') {
            await saveProgress();
            return undefined;
          }
          const winner = choice.item === a ? aToken : bToken;
          decisions.push({ a: aToken, b: bToken, winner });
          used.add(decisions.length - 1);
          await saveProgress(progress);
          return choice.item;
        }, additions);
        if (ranks && decisions.length) {
          const confirmation = await vscode.window.showQuickPick([
            { label: 'Save ranking', action: 'save' },
            { label: 'Undo', action: 'undo' },
            { label: 'Cancel', action: 'cancel' },
          ], { title: 'User Preference', placeHolder: 'Review the last choice or save the ranking' });
          if (!confirmation) return false;
          if (confirmation.action === 'undo') throw new Undo();
          if (confirmation.action === 'cancel') { await saveProgress(); return false; }
        }
        break;
      } catch (error) {
        if (!(error instanceof Undo)) throw error;
        decisions.pop();
        await saveProgress(progress);
      }
    }
  }
  if (!ranks) return false;
  const changes = snapshots.map(({ scope, uri, text, board }) => {
    for (const list of board.lists)
      for (const card of list.cards) {
        const item = items.find(
          (item) => item.boardId === scope.boardId && item.listId === list.id && item.cardId === card.id
        );
        if (item) card.userPreference = ranks.get(item)!;
      }
    return { uri, text, updated: JSON.stringify(board, null, 2) };
  }).filter(({ text, updated }) => text !== updated);
  for (const { uri, text } of snapshots) await ensureUnchanged(uri, text);
  const written: string[] = [];
  try {
    for (const { uri, text, updated } of changes) {
      await ensureUnchanged(uri, text);
      await vscode.workspace.fs.writeFile(uri, encoder.encode(updated));
      written.push(uri.fsPath);
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (written.length)
      throw new Error(`Some boards were saved before the update stopped: ${written.join(', ')}. ${detail} Resume user preference to finish.`);
    throw new Error(`Could not save user preferences. ${detail} Resume user preference to retry.`);
  }
  await saveProgress();
  if (clear && sessionKey && savedKey && savedKey !== key) {
    const current = { ...(state.get<Record<string, Progress>>(preferenceProgressKey) ?? {}) };
    delete current[savedKey];
    await state.update(preferenceProgressKey, current);
  }
  return true;
}
