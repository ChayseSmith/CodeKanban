import { describe, it, expect, afterEach, vi } from 'vitest';
import * as vscode from 'vscode';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDocFromServer, writeBatch, serverTimestamp } from 'firebase/firestore';
import { CloudService } from '../cloud/service';
import { clone } from '../cloud/model';
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST && !!process.env.FIREBASE_AUTH_EMULATOR_HOST;
const services: CloudService[] = [];
let count = 0;
function context(secrets = new Map<string, string>()) {
  const values = new Map<string, unknown>();
  const state = {
    get: (key: string, fallback?: unknown) => (values.has(key) ? values.get(key) : fallback),
    update: async (key: string, value: unknown) => {
      values.set(key, value);
    },
  };
  const event = new vscode.EventEmitter<{ key: string }>();
  return {
    context: {
      subscriptions: [],
      globalStorageUri: vscode.Uri.parse('file:///cloud-integration-' + ++count),
      globalState: state,
      workspaceState: state,
      secrets: {
        get: async (key: string) => secrets.get(key),
        store: async (key: string, value: string) => {
          secrets.set(key, value);
          event.fire({ key });
        },
        delete: async (key: string) => {
          secrets.delete(key);
          event.fire({ key });
        },
        onDidChange: event.event,
      },
    } as unknown as vscode.ExtensionContext,
    secrets,
  };
}
function service(name: string, ctx = context().context) {
  const instance = new CloudService(ctx, {
    projectId: 'demo-kanban-sync',
    name,
    authHost: process.env.FIREBASE_AUTH_EMULATOR_HOST!,
    firestoreHost: process.env.FIRESTORE_EMULATOR_HOST!,
  });
  services.push(instance);
  return instance;
}
async function until(description: string, test: () => boolean) {
  await vi.waitFor(() => expect(test(), description).toBe(true), { timeout: 15000, interval: 25 });
}
const native = (id: string) => ({
  id,
  name: 'Workspace',
  parent: '',
  vscodeSourceHash: 'source',
  columns: [
    {
      id: 'todo',
      name: 'To Do',
      cards: [{ id: 'one', title: 'First', description: '', labels: '', tasks: [], commentsText: '' }],
    },
  ],
});
afterEach(async () => {
  for (const instance of services.splice(0)) {
    for (const subscription of instance.context.subscriptions) subscription.dispose();
    instance.dispose();
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
});
describe.skipIf(!enabled)('Firebase emulator client integration', () => {
  it('authenticates, migrates records and streams edits between clients without leaking to another account', async () => {
    const id = crypto.randomUUID(),
      email = id + '@example.com',
      password = 'test-password-123';
    const first = service('first-' + id);
    await first.ready();
    const credentials = await createUserWithEmailAndPassword(first.auth, email, password);
    await until('Migrating client connects with its authenticated account', () => first.info().connected && first.uid() === credentials.user.uid);
    await first.uploadNativeBoard(native(id), 'migration-' + id);
    await first.sync();
    expect(first.get(id).columns[0].cards[0].title).toBe('First');
    const second = service('second-' + id);
    await second.ready();
    await signInWithEmailAndPassword(second.auth, email, password);
    await until('Second client receives the migrated board', () => second.boards().has(id));
    const snapshot = first.snapshot(id),
      edited = clone(snapshot.board);
    edited.columns[0].cards[0].title = 'Edited on desktop';
    await first.write(id, snapshot.board, edited, snapshot.records);
    await first.flush();
    await until('Second client receives the live card edit', () => second.get(id).columns[0].cards[0].title === 'Edited on desktop');
    expect(first.pending()).toBe(0);
    const outsider = service('outsider-' + id);
    await outsider.ready();
    await createUserWithEmailAndPassword(outsider.auth, 'other-' + email, password);
    await until('Outsider connects to its own account', () => outsider.info().connected);
    await expect(
      getDocFromServer(doc(outsider.db, 'users', credentials.user.uid, 'records', Object.keys(snapshot.records)[0]))
    ).rejects.toThrow();
  }, 30000);
  it('persists sign-in only in SecretStorage and restores it after the extension restarts', async () => {
    const id = crypto.randomUUID(),
      store = context();
    const first = service('persist-' + id, store.context);
    await first.ready();
    const credentials = await createUserWithEmailAndPassword(first.auth, id + '@example.com', 'test-password-123');
    await until('First client restores the signed-in account', () => first.uid() === credentials.user.uid);
    expect([...store.secrets.keys()].some((key) => key.startsWith('code-kanban.firebase.'))).toBe(true);
    for (const subscription of first.context.subscriptions) subscription.dispose();
    first.dispose();
    services.splice(services.indexOf(first), 1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const restored = service('persist-' + id, context(store.secrets).context);
    await restored.ready();
    expect(restored.auth.currentUser?.uid).toBe(credentials.user.uid);
  }, 30000);
  it('loads shared boards and honors a write-to-read downgrade in real time', async () => {
    const id = crypto.randomUUID(),
      owner = service('owner-' + id),
      reader = service('reader-' + id);
    await Promise.all([owner.ready(), reader.ready()]);
    await createUserWithEmailAndPassword(owner.auth, 'owner-' + id + '@example.com', 'test-password-123');
    await createUserWithEmailAndPassword(reader.auth, 'reader-' + id + '@example.com', 'test-password-123');
    await until('Owner and collaborator connect to Firestore', () => owner.info().connected && reader.info().connected);
    await owner.uploadNativeBoard(native(id), 'shared-migration-' + id);
    await owner.sync();
    const { window } = await import('./vscodeMock');
    window.showWarningMessage.mockResolvedValueOnce('Enable collaboration' as never);
    window.showInputBox.mockResolvedValueOnce(undefined);
    await owner.share(id);
    const policy = doc(owner.db, 'sharedBoards', id),
      batch = writeBatch(owner.db);
    batch.update(policy, { grants: { [reader.uid()]: 'write' }, updatedAt: serverTimestamp() });
    batch.set(doc(owner.db, 'users', reader.uid(), 'sharedRoots', id), { boardId: id, updatedAt: serverTimestamp() });
    await batch.commit();
    await until('Collaborator receives write access', () => reader.writable('shared:' + id));
    const state = reader.snapshot('shared:' + id),
      edit = clone(state.board);
    edit.columns[0].cards[0].title = 'Collaborator update';
    await reader.write('shared:' + id, state.board, edit, state.records);
    await reader.flush();
    await until('Owner receives the live collaborator edit', () => owner.get('shared:' + id).columns[0].cards[0].title === 'Collaborator update');
    const downgrade = writeBatch(owner.db);
    downgrade.update(policy, { grants: { [reader.uid()]: 'read' }, updatedAt: serverTimestamp() });
    await downgrade.commit();
    await until('Collaborator loses write access after the downgrade', () => !reader.writable('shared:' + id));
    await expect(reader.write('shared:' + id, edit, state.board, state.records)).rejects.toThrow('read-only');
  }, 30000);
});
