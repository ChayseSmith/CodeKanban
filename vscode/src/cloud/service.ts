import * as vscode from 'vscode';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  initializeAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendEmailVerification,
  sendPasswordResetEmail,
  onAuthStateChanged,
  connectAuthEmulator,
  type Auth,
  type Persistence,
} from 'firebase/auth';
import {
  initializeFirestore,
  collection,
  doc,
  onSnapshot,
  query,
  where,
  getDocFromServer,
  getDocsFromServer,
  runTransaction,
  writeBatch,
  serverTimestamp,
  enableNetwork,
  connectFirestoreEmulator,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { randomUUID } from 'node:crypto';
import {
  clone,
  canonical,
  decode,
  encode,
  role,
  Replica,
  DELETED,
  type Json,
  type Records,
  type Pending,
} from './model';
import { secretPersistence } from './secretPersistence';
import bundled from './firebaseConfig.json';
import type { CloudInfo } from './types';
type Shared = {
  replica: Replica;
  meta?: Json;
  server: boolean;
  denied: boolean;
  listeners: Unsubscribe[];
  content: boolean;
};
export class CloudService implements vscode.Disposable {
  readonly app;
  readonly auth: Auth;
  readonly db: Firestore;
  private event = new vscode.EventEmitter<void>();
  readonly onDidChange = this.event.event;
  private privateReplica = new Replica();
  private shared = new Map<string, Shared>();
  private listeners: Unsubscribe[] = [];
  private metadata = new Map<string, Json>();
  private generation = 0;
  private account = '';
  private status = 'Sign in to sync cloud boards';
  private connected = false;
  private cacheTail: Promise<void> = Promise.resolve();
  private flushing = false;
  private conflict = false;
  private authReady: Promise<void>;
  private readyResolve!: () => void;
  private disposed = false;
  constructor(
    readonly context: vscode.ExtensionContext,
    testing?: { projectId: string; name: string; authHost: string; firestoreHost: string }
  ) {
    if (
      testing &&
      (!testing.projectId.startsWith('demo-') ||
        ![testing.authHost, testing.firestoreHost].every((host) => /^(127\.0\.0\.1|localhost):[0-9]+$/.test(host)))
    )
      throw new Error('Cloud tests require local demo emulators.');
    const configured = vscode.workspace.getConfiguration('code-kanban').get<Json>('cloud-config');
    const config = testing
      ? { projectId: testing.projectId, apiKey: 'fake-emulator-key', authDomain: 'localhost' }
      : configured?.projectId
        ? configured
        : bundled;
    if (!testing && config.projectId !== bundled.projectId)
      throw new Error('The cloud-config override must use this application’s Firebase project.');
    this.app = initializeApp(config, testing?.name ?? 'code-kanban-cloud-' + config.projectId);
    this.auth = initializeAuth(this.app, { persistence: secretPersistence(context.secrets) as unknown as Persistence });
    if (testing) connectAuthEmulator(this.auth, 'http://' + testing.authHost, { disableWarnings: true });
    this.db = initializeFirestore(this.app, {});
    if (testing) {
      const [host, port] = testing.firestoreHost.split(':');
      connectFirestoreEmulator(this.db, host, Number(port));
    }
    this.authReady = new Promise((resolve) => {
      this.readyResolve = resolve;
    });
    context.subscriptions.push({
      dispose: onAuthStateChanged(this.auth, (user) => {
        void this.connect(user?.uid ?? '').finally(() => this.readyResolve());
      }),
    });
  }
  async ready() {
    await this.authReady;
  }
  uid() {
    return this.account;
  }
  ownsUri(uri: vscode.Uri) {
    return !!this.account && uri.authority.toLowerCase() === this.account.toLowerCase();
  }
  pending() {
    return (
      Object.keys(this.privateReplica.pending).length +
      [...this.shared.values()].reduce((sum, state) => sum + Object.keys(state.replica.pending).length, 0)
    );
  }
  private changed() {
    if (!this.disposed) this.event.fire();
  }
  info(uri?: vscode.Uri): CloudInfo {
    const cloud = uri?.scheme === 'kanban-cloud';
    return {
      status: this.status,
      email: this.auth.currentUser?.email ?? undefined,
      connected: this.connected,
      pending: this.pending(),
      cloud,
      readonly: cloud ? !this.ownsUri(uri!) || !this.writable(this.key(uri!)) : !!(uri && this.mapped(uri)),
      canMigrate: uri?.scheme === 'file' && !this.mapped(uri),
    };
  }
  private cacheUri(uid: string) {
    return vscode.Uri.joinPath(
      this.context.globalStorageUri,
      'cloud-' + this.app.options.projectId + '-' + uid + '.json'
    );
  }
  private async persist() {
    if (!this.account) return;
    const uid = this.account;
    const value = canonical({
      version: 1,
      private: this.privateReplica.json(),
      shared: Object.fromEntries(
        [...this.shared].map(([id, state]) => [id, { replica: state.replica.json(), meta: state.meta ?? null }])
      ),
    });
    const uri = this.cacheUri(uid);
    const temporary = vscode.Uri.joinPath(
      this.context.globalStorageUri,
      'cloud-' + this.app.options.projectId + '-' + uid + '.tmp'
    );
    const write = async () => {
      await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
      await vscode.workspace.fs.writeFile(temporary, Buffer.from(value));
      await vscode.workspace.fs.rename(temporary, uri, { overwrite: true });
    };
    this.cacheTail = this.cacheTail.catch(() => undefined).then(write);
    await this.cacheTail;
  }
  private receive(snapshot: any): Records {
    const records: Records = {};
    for (const entry of snapshot.docs) {
      const data = entry.data();
      if (data.schema !== 1 || typeof data.json !== 'string') throw new Error('Unsupported cloud record schema.');
      records[entry.id] = canonical(JSON.parse(data.json));
    }
    return records;
  }
  private async connect(uid: string) {
    const generation = ++this.generation;
    for (const stop of this.listeners) stop();
    this.listeners = [];
    for (const state of this.shared.values()) for (const stop of state.listeners) stop();
    this.shared.clear();
    this.metadata.clear();
    this.privateReplica = new Replica();
    this.account = uid;
    this.connected = false;
    this.flushing = false;
    this.conflict = false;
    this.status = uid ? 'Connecting to Firestore…' : 'Sign in to sync cloud boards';
    this.changed();
    if (!uid) return;
    try {
      const cached = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(this.cacheUri(uid))).toString('utf8'));
      if (generation !== this.generation) return;
      this.privateReplica = Replica.read(cached.private ?? {});
      for (const [id, value] of Object.entries(cached.shared ?? {}) as [string, any][]) {
        const state: Shared = {
          replica: Replica.read(value.replica),
          meta: value.meta ?? undefined,
          server: false,
          denied: false,
          listeners: [],
          content: false,
        };
        this.shared.set(id, state);
        if (state.meta) this.metadata.set(id, state.meta);
      }
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError && error.code === 'FileNotFound'))
        this.status = 'Cloud cache could not be read; sign in and refresh before editing.';
    }
    if (generation !== this.generation) return;
    this.changed();
    this.listeners.push(
      onSnapshot(
        collection(this.db, 'users', uid, 'records'),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (generation !== this.generation || snapshot.metadata.hasPendingWrites) return;
          if (snapshot.metadata.fromCache) {
            this.connected = false;
            this.status = 'Offline; edits are queued locally';
            this.changed();
            return;
          }
          try {
            this.privateReplica.receive(this.receive(snapshot));
            this.connected = !snapshot.metadata.fromCache;
            if (!this.conflict)
              this.status = this.connected ? 'Connected to Firestore' : 'Offline; edits are queued locally';
            void this.persist()
              .then(() => {
                this.changed();
                void this.flush();
              })
              .catch((error) => this.problem(error));
          } catch (error) {
            this.problem(error);
          }
        },
        (error) => this.problem(error)
      )
    );
    this.listeners.push(
      onSnapshot(
        collection(this.db, 'users', uid, 'sharedRoots'),
        (snapshot) => {
          if (generation !== this.generation) return;
          for (const entry of snapshot.docs) this.watch(entry.id);
          this.changed();
        },
        (error) => this.problem(error)
      )
    );
    for (const id of this.shared.keys()) this.watch(id);
    if (this.auth.currentUser?.email) void this.registerEmail().catch((error) => this.problem(error));
  }
  private problem(error: unknown) {
    this.status = String(error instanceof Error ? error.message : error);
    this.changed();
  }
  async registerEmail() {
    const user = this.auth.currentUser;
    if (!user?.email) return;
    await user.getIdToken(true);
    const batch = writeBatch(this.db);
    batch.set(doc(this.db, 'userDirectory', user.uid), {
      email: user.email.toLowerCase(),
      emailVerified: user.emailVerified,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }
  private watch(id: string) {
    let state = this.shared.get(id);
    if (!state) {
      state = { replica: new Replica(), server: false, denied: false, listeners: [], content: false };
      this.shared.set(id, state);
    }
    if (state.listeners.length) return;
    const current = state,
      generation = this.generation;
    current.listeners.push(
      onSnapshot(
        doc(this.db, 'sharedBoards', id),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (generation !== this.generation) return;
          if (!snapshot.exists()) {
            current.denied = true;
            this.changed();
            return;
          }
          current.meta = snapshot.data();
          current.server = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
          current.denied = !!current.meta.deleted;
          this.metadata.set(id, current.meta);
          for (const parent of current.meta.ancestors ?? []) this.watch(parent);
          for (const [key, session] of this.shared) this.watchContent(key, session);
          void this.persist()
            .then(() => this.changed())
            .catch((error) => this.problem(error));
        },
        (error) => {
          if (generation !== this.generation) return;
          current.denied = true;
          current.server = false;
          this.metadata.delete(id);
          this.problem(error);
        }
      )
    );
  }
  private watchContent(id: string, state: Shared) {
    if (state.content || !['owner', 'read', 'write'].includes(role(this.account, id, this.metadata))) return;
    state.content = true;
    const generation = this.generation;
    state.listeners.push(
      onSnapshot(
        collection(this.db, 'sharedBoards', id, 'records'),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (generation !== this.generation || snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache)
            return;
          try {
            const records = this.receive(snapshot);
            for (const value of Object.values(records)) {
              const record = JSON.parse(value);
              if (!record.deleted && record.boardId !== id) throw new Error('Shared board identity mismatch.');
            }
            state.replica.receive(records);
            state.denied = false;
            void this.persist()
              .then(() => {
                this.changed();
                void this.flush();
              })
              .catch((error) => this.problem(error));
          } catch (error) {
            this.problem(error);
          }
        },
        (error) => {
          if (generation === this.generation) {
            state.denied = true;
            this.problem(error);
          }
        }
      )
    );
    state.listeners.push(
      onSnapshot(
        collection(this.db, 'sharedBoards', id, 'children'),
        (snapshot) => {
          if (generation === this.generation) for (const child of snapshot.docs) this.watch(child.id);
        },
        (error) => this.problem(error)
      )
    );
  }
  boards(): Map<string, Json> {
    const result = new Map<string, Json>();
    for (const board of decode(this.privateReplica.records)) result.set(board.id, board);
    for (const [id, state] of this.shared) {
      if (state.denied || !state.meta || !['owner', 'read', 'write'].includes(role(this.account, id, this.metadata)))
        continue;
      const board = decode(state.replica.records).find((board) => board.id === id);
      if (board) {
        result.delete(id);
        result.set('shared:' + id, board);
      }
    }
    return result;
  }
  key(uri: vscode.Uri) {
    if (!this.ownsUri(uri))
      throw vscode.FileSystemError.NoPermissions('Sign in to the account that owns this cloud workspace.');
    return decodeURIComponent(
      uri.path
        .split('/')
        .pop()!
        .replace(/\.kanban$/, '')
    );
  }
  uri(key: string) {
    if (!key.startsWith('shared:') && this.boards().has('shared:' + key)) key = 'shared:' + key;
    return vscode.Uri.from({
      scheme: 'kanban-cloud',
      authority: this.account,
      path: '/boards/' + encodeURIComponent(key) + '.kanban',
    });
  }
  parentKey(key: string, board: Json) {
    if (key.startsWith('shared:')) {
      const parent = this.shared.get(key.slice(7))?.meta?.parentId;
      return parent && this.boards().has('shared:' + parent) ? 'shared:' + parent : '';
    }
    return board.parent ?? '';
  }
  writable(key: string) {
    if (!this.account) return false;
    if (!key.startsWith('shared:')) return key !== '.todo' && this.boards().has(key);
    const id = key.slice(7),
      state = this.shared.get(id);
    return (
      !!state?.server &&
      !state.denied &&
      this.boards().has(key) &&
      ['owner', 'write'].includes(role(this.account, id, this.metadata))
    );
  }
  canConfigure(uri: vscode.Uri) {
    if (uri.scheme !== 'kanban-cloud') return !this.mapped(uri);
    if (!this.ownsUri(uri)) return false;
    const key = this.key(uri);
    return (
      this.writable(key) && (!key.startsWith('shared:') || role(this.account, key.slice(7), this.metadata) === 'owner')
    );
  }
  get(key: string) {
    const board = this.boards().get(key);
    if (!board) throw vscode.FileSystemError.FileNotFound('Cloud board is not loaded or access was removed.');
    return clone(board);
  }
  private state(key: string) {
    if (key.startsWith('shared:')) {
      const state = this.shared.get(key.slice(7));
      if (!state) throw new Error('Shared board is not loaded.');
      return state.replica;
    }
    return this.privateReplica;
  }
  snapshot(key: string) {
    return { board: this.get(key), records: clone(this.state(key).records) };
  }
  async write(key: string, before: Json, after: Json, baseline?: Records) {
    if (!this.writable(key))
      throw vscode.FileSystemError.NoPermissions(
        'This cloud board is read-only or its permissions have not been confirmed.'
      );
    const previous = encode(before),
      next = encode(after);
    for (const id of Object.keys(previous)) {
      const prior = JSON.parse(previous[id]),
        following = next[id] ? JSON.parse(next[id]) : undefined,
        cached = baseline?.[id] ? JSON.parse(baseline[id]) : undefined;
      if (cached && !cached.deleted) {
        const originalOrder = prior.order;
        prior.order = cached.order;
        previous[id] = canonical(prior);
        if (
          following &&
          (prior.kind === 'board' || (following.order === originalOrder && following.columnId === prior.columnId))
        ) {
          following.order = cached.order;
          next[id] = canonical(following);
        }
      }
    }
    if (key.startsWith('shared:') && role(this.account, key.slice(7), this.metadata) !== 'owner') {
      const boardKey = Object.keys(previous).find((id) => JSON.parse(previous[id]).kind === 'board');
      if (boardKey && previous[boardKey] !== next[boardKey])
        throw vscode.FileSystemError.NoPermissions('Only the owner can change shared board settings.');
    }
    const replica = this.state(key),
      snapshot = replica.json();
    try {
      replica.edit(previous, next);
      await this.persist();
    } catch (error) {
      const restored = Replica.read(snapshot);
      replica.records = restored.records;
      replica.remoteRecords = restored.remoteRecords;
      replica.pending = restored.pending;
      throw error;
    }
    this.changed();
    void this.flush();
  }
  private collectionFor(key: string) {
    return key === 'private'
      ? collection(this.db, 'users', this.account, 'records')
      : collection(this.db, 'sharedBoards', key.slice(7), 'records');
  }
  async flush() {
    if (this.flushing || this.conflict || !this.account || !this.connected) return;
    this.flushing = true;
    const generation = this.generation;
    try {
      for (const [key, replica] of [
        ['private', this.privateReplica],
        ...[...this.shared]
          .filter(([id]) => this.writable('shared:' + id))
          .map(([id, state]) => ['shared:' + id, state.replica]),
      ] as [string, Replica][]) {
        while (Object.keys(replica.pending).length) {
          const selected = Object.entries(replica.pending)
            .slice(0, 100)
            .map(([id, value]) => [id, clone(value)] as [string, Pending]);
          await runTransaction(this.db, async (transaction) => {
            const existing = await Promise.all(
              selected.map(([id]) => transaction.get(doc(this.collectionFor(key), id)))
            );
            for (let i = 0; i < selected.length; i++) {
              const [id, write] = selected[i],
                data = existing[i].data();
              const value = data?.json ? canonical(JSON.parse(data.json)) : DELETED;
              if (data?.changeId !== write.token && value !== write.base && value !== write.json)
                throw new Error(
                  'Cloud edit conflict. Pending edits were kept. Use Cloud sync → Discard pending edits only after saving a copy of your changes.'
                );
            }
            for (const [id, write] of selected) {
              const parsed = JSON.parse(write.json);
              transaction.set(doc(this.collectionFor(key), id), {
                schema: 1,
                json: write.json,
                changeId: write.token,
                updatedAt: serverTimestamp(),
                ...(key === 'private' ? {} : { kind: write.kind ?? parsed.kind ?? JSON.parse(write.base).kind }),
              });
            }
          });
          if (generation !== this.generation) return;
          for (const [id, write] of selected) replica.acknowledged(id, write);
          await this.persist();
          this.changed();
        }
      }
      this.status = 'Connected to Firestore';
    } catch (error) {
      this.conflict = String(error).includes('Cloud edit conflict') || (error as any)?.code === 'permission-denied';
      this.problem(error);
    } finally {
      if (generation === this.generation) this.flushing = false;
    }
  }
  async sync() {
    await this.ready();
    if (this.auth.currentUser && this.auth.currentUser.uid !== this.account)
      await this.connect(this.auth.currentUser.uid);
    if (!this.account) throw new Error('Sign in to Firebase first.');
    await enableNetwork(this.db);
    // Permission errors terminate Firestore listeners. An explicit sync reattaches
    // shared listeners so a later grant can restore access without reloading VS Code.
    for (const [id, state] of this.shared) {
      for (const stop of state.listeners) stop();
      state.listeners = [];
      state.content = false;
      state.server = false;
      this.watch(id);
    }
    this.conflict = false;
    const snapshot = await getDocsFromServer(collection(this.db, 'users', this.account, 'records'));
    this.privateReplica.receive(this.receive(snapshot));
    this.connected = true;
    await this.persist();
    await this.flush();
    this.changed();
  }
  async discardPending() {
    const choice = await vscode.window.showWarningMessage(
      'Discard ALL queued cloud edits for this account on this computer? Export/copy any changes you need first.',
      { modal: true },
      'Discard pending edits'
    );
    if (!choice) return;
    for (const replica of [this.privateReplica, ...[...this.shared.values()].map((state) => state.replica)]) {
      replica.pending = {};
      replica.records = clone(replica.remoteRecords);
    }
    this.conflict = false;
    await this.persist();
    await this.sync();
  }
  async signIn() {
    await this.ready();
    const email = await vscode.window.showInputBox({ prompt: 'Kanban account email', ignoreFocusOut: true });
    if (!email) return;
    const password = await vscode.window.showInputBox({
      prompt: 'Kanban account password',
      password: true,
      ignoreFocusOut: true,
    });
    if (!password) return;
    await signInWithEmailAndPassword(this.auth, email.trim(), password);
  }
  async signOut() {
    if (this.pending()) throw new Error('Finish syncing or explicitly discard pending edits before signing out.');
    await this.cacheTail;
    await signOut(this.auth);
  }
  async accountMenu() {
    await this.ready();
    const choice = await vscode.window.showQuickPick(
      this.auth.currentUser
        ? [
            'Refresh account',
            'Send email verification',
            'Board invitations',
            'Share current board',
            'Open cloud boards',
            'Attach workspace boards',
            'Discard pending edits',
            'Sign out',
          ]
        : ['Sign in', 'Create account', 'Reset password']
    );
    if (choice === 'Sign in') await this.signIn();
    else if (choice === 'Create account') {
      const email = await vscode.window.showInputBox({ prompt: 'New account email' }),
        password = email
          ? await vscode.window.showInputBox({ prompt: 'New account password', password: true, ignoreFocusOut: true })
          : undefined;
      if (email && password) await createUserWithEmailAndPassword(this.auth, email.trim(), password);
    } else if (choice === 'Reset password') {
      const email = await vscode.window.showInputBox({ prompt: 'Account email' });
      if (email) await sendPasswordResetEmail(this.auth, email.trim());
    } else if (choice === 'Send email verification' && this.auth.currentUser) {
      await sendEmailVerification(this.auth.currentUser);
      void vscode.window.showInformationMessage(
        'Verification email sent. Follow its link, then choose Refresh account.'
      );
    } else if (choice === 'Refresh account' && this.auth.currentUser) {
      await this.auth.currentUser.reload();
      await this.registerEmail();
      await this.sync();
    } else if (choice === 'Board invitations') await this.invitations();
    else if (choice === 'Discard pending edits') await this.discardPending();
    else if (choice === 'Sign out') await this.signOut();
    return choice;
  }
  async invitations() {
    const user = this.auth.currentUser;
    if (!user?.emailVerified) throw new Error('Verify your email, then use Cloud sync → Refresh account.');
    const results = await getDocsFromServer(
      query(collection(this.db, 'boardInvites'), where('email', '==', user.email!.toLowerCase()))
    );
    const choices = results.docs
      .filter((entry) => entry.data().state === 'pending')
      .map((entry) => ({ label: entry.data().boardName, description: entry.data().role, entry }));
    if (!choices.length) {
      void vscode.window.showInformationMessage('No pending board invitations.');
      return;
    }
    const picked = await vscode.window.showQuickPick(choices);
    if (!picked) return;
    const action = await vscode.window.showQuickPick(['Accept', 'Decline']);
    if (!action) return;
    const value = picked.entry.data(),
      batch = writeBatch(this.db);
    if (action === 'Accept') {
      batch.update(doc(this.db, 'sharedBoards', value.boardId), {
        ['grants.' + user.uid]: value.role,
        ['emails.' + user.uid]: user.email!.toLowerCase(),
        acceptedInvite: picked.entry.id,
        updatedAt: serverTimestamp(),
      });
      batch.update(picked.entry.ref, { state: 'accepted', acceptedBy: user.uid });
      batch.set(doc(this.db, 'users', user.uid, 'sharedRoots', value.boardId), {
        boardId: value.boardId,
        updatedAt: serverTimestamp(),
      });
    } else batch.update(picked.entry.ref, { state: 'declined' });
    await batch.commit();
  }
  async uploadNativeBoard(board: Json, migrationId: string) {
    if (!this.auth.currentUser || !this.account) throw new Error('Sign in before migrating.');
    const records = encode({ ...board, vscodeMigrationId: migrationId }),
      boardKey = Object.keys(records).find((id) => JSON.parse(records[id]).kind === 'board')!,
      target = collection(this.db, 'users', this.account, 'records');
    const existing = await getDocFromServer(doc(target, boardKey));
    if (existing.exists()) {
      const record = JSON.parse(existing.data().json);
      if (record.data?.vscodeMigrationId === migrationId && record.data?.vscodeSourceHash === board.vscodeSourceHash)
        return;
      throw new Error(
        'The migration already has a different cloud copy. Local files were preserved; open cloud boards to reconcile the versions.'
      );
    }
    const entries = Object.entries(records).filter(([id]) => id !== boardKey);
    for (let offset = 0; offset < entries.length; offset += 100) {
      const chunk = entries.slice(offset, offset + 100);
      await runTransaction(this.db, async (transaction) => {
        const current = await Promise.all(chunk.map(([id]) => transaction.get(doc(target, id))));
        for (let i = 0; i < chunk.length; i++)
          if (current[i].exists() && canonical(JSON.parse(current[i].data()!.json)) !== chunk[i][1])
            throw new Error('A migration record changed in the cloud; it was not overwritten.');
        for (const [id, json] of chunk)
          transaction.set(doc(target, id), { schema: 1, json, changeId: migrationId, updatedAt: serverTimestamp() });
      });
    }
    await runTransaction(this.db, async (transaction) => {
      const old = await transaction.get(doc(target, boardKey));
      if (old.exists()) {
        const value = JSON.parse(old.data()!.json).data;
        if (value.vscodeMigrationId === migrationId && value.vscodeSourceHash === board.vscodeSourceHash) return;
        throw new Error('The cloud board was created elsewhere during migration.');
      }
      transaction.set(doc(target, boardKey), {
        schema: 1,
        json: records[boardKey],
        changeId: migrationId,
        updatedAt: serverTimestamp(),
      });
    });
  }
  async share(key: string) {
    if (!this.auth.currentUser) throw new Error('Sign in first.');
    if (!key.startsWith('shared:')) {
      if (this.pending()) throw new Error('Finish syncing pending edits before sharing.');
      const all = this.boards();
      let root = key;
      const visited = new Set<string>();
      while (
        all.get(root)?.parent &&
        !String(all.get(root)!.parent).startsWith('shared:') &&
        all.has(all.get(root)!.parent)
      ) {
        if (visited.has(root)) throw new Error('Board parent cycle.');
        visited.add(root);
        root = all.get(root)!.parent;
      }
      const family = [root];
      for (let i = 0; i < family.length; i++)
        for (const [id, board] of all)
          if (!id.startsWith('shared:') && board.parent === family[i] && !family.includes(id)) family.push(id);
      const depths = new Map<string, number>();
      for (const id of family) {
        const depth = (depths.get(all.get(id)!.parent) ?? -1) + 1;
        if (depth >= 8) throw new Error('Shared boards support at most eight board levels.');
        depths.set(id, depth);
      }
      const yes = await vscode.window.showWarningMessage(
        'Enable collaboration for this board tree? It stays private until invited. All ' +
          family.length +
          ' boards will move to shared storage.',
        { modal: true },
        'Enable collaboration'
      );
      if (!yes) return;
      for (const id of family) {
        const board = all.get(id)!,
          external = String(board.parent ?? '').startsWith('shared:'),
          parent = external ? String(board.parent).slice(7) : family.includes(board.parent) ? board.parent : '';
        const ancestors: string[] = [];
        let at = parent;
        while (at) {
          const known = this.metadata.get(at);
          if (known) {
            if (known.ownerId !== this.account) throw new Error('Only the owner can create nested shared boards.');
            ancestors.unshift(...(known.ancestors ?? []), at);
            break;
          }
          ancestors.unshift(at);
          const next = all.get(at)?.parent ?? '';
          at = String(next).startsWith('shared:') ? String(next).slice(7) : next;
        }
        if (ancestors.length >= 8) throw new Error('Shared boards support at most eight board levels.');
        const metadata = {
          ownerId: this.account,
          parentId: parent,
          ancestors,
          grants: {},
          emails: {},
          deleted: false,
          updatedAt: serverTimestamp(),
        };
        const reference = doc(this.db, 'sharedBoards', id),
          old = await getDocFromServer(reference);
        if (!old.exists()) {
          const batch = writeBatch(this.db);
          batch.set(reference, metadata);
          await batch.commit();
        } else if (old.data().ownerId !== this.account || old.data().parentId !== parent)
          throw new Error('Shared board ownership/hierarchy conflict.');
        const entries = Object.entries(encode({ ...board, parent }));
        for (let i = 0; i < entries.length; i += 100) {
          const chunk = entries.slice(i, i + 100);
          await runTransaction(this.db, async (transaction) => {
            const existing = await Promise.all(
              chunk.map(([recordId]) => transaction.get(doc(this.db, 'sharedBoards', id, 'records', recordId)))
            );
            for (let j = 0; j < chunk.length; j++) {
              if (existing[j].exists() && canonical(JSON.parse(existing[j].data()!.json)) !== chunk[j][1])
                throw new Error(
                  'The shared copy changed during publishing. Cloud and local copies were preserved for reconciliation.'
                );
            }
            for (const [recordId, json] of chunk)
              transaction.set(doc(this.db, 'sharedBoards', id, 'records', recordId), {
                schema: 1,
                json,
                kind: JSON.parse(json).kind,
                changeId: randomUUID(),
                updatedAt: serverTimestamp(),
              });
          });
        }
      }
      for (const id of family) {
        const board = all.get(id)!;
        const batch = writeBatch(this.db);
        batch.set(doc(this.db, 'users', this.account, 'sharedRoots', id), {
          boardId: id,
          updatedAt: serverTimestamp(),
        });
        const parent = String(board.parent ?? '').replace(/^shared:/, '');
        if (parent)
          batch.set(doc(this.db, 'sharedBoards', parent, 'children', id), {
            boardId: id,
            updatedAt: serverTimestamp(),
          });
        await batch.commit();
      }
      for (const id of family) {
        const entries = Object.entries(encode(all.get(id)!));
        for (let i = 0; i < entries.length; i += 100) {
          const batch = writeBatch(this.db);
          for (const [recordId] of entries.slice(i, i + 100))
            batch.set(doc(this.db, 'users', this.account, 'records', recordId), {
              schema: 1,
              json: DELETED,
              changeId: randomUUID(),
              updatedAt: serverTimestamp(),
            });
          await batch.commit();
        }
      }
      key = 'shared:' + key;
    }
    const id = key.slice(7);
    const metadata = await getDocFromServer(doc(this.db, 'sharedBoards', id));
    if (metadata.data()?.ownerId !== this.account) throw new Error('Only the owner can invite collaborators.');
    const email = await vscode.window.showInputBox({ prompt: 'Collaborator email (in-app invitation)' });
    if (!email) return;
    const permission = await vscode.window.showQuickPick(['Read', 'Write']);
    if (!permission) return;
    const board = this.boards().get(key);
    const batch = writeBatch(this.db);
    batch.set(doc(collection(this.db, 'boardInvites')), {
      boardId: id,
      boardName: board?.name ?? 'Shared board',
      ownerId: this.account,
      email: email.trim().toLowerCase(),
      role: permission.toLowerCase(),
      state: 'pending',
      acceptedBy: '',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    void vscode.window.showInformationMessage(
      'Invitation created. The recipient accepts under Cloud sync → Board invitations.'
    );
  }
  mapped(uri: vscode.Uri): { uid: string; id: string; relativePath: string } | undefined {
    return this.context.globalState.get<Record<string, { uid: string; id: string; relativePath: string }>>(
      'code-kanban.cloud-files'
    )?.[uri.toString()];
  }
  mappedUri(uri: vscode.Uri) {
    const mapped = this.mapped(uri);
    return mapped
      ? vscode.Uri.from({
          scheme: 'kanban-cloud',
          authority: mapped.uid,
          path:
            '/boards/' +
            encodeURIComponent(this.boards().has('shared:' + mapped.id) ? 'shared:' + mapped.id : mapped.id) +
            '.kanban',
        })
      : uri;
  }
  dispose() {
    this.disposed = true;
    this.generation++;
    for (const stop of this.listeners) stop();
    for (const state of this.shared.values()) for (const stop of state.listeners) stop();
    this.event.dispose();
    void deleteApp(this.app);
  }
}
export let cloud: CloudService | undefined;
export function installCloud(context: vscode.ExtensionContext) {
  cloud = new CloudService(context);
  context.subscriptions.push(cloud);
  return cloud;
}
