import type { SecretStorage, Disposable } from 'vscode';
/** The pinned Firebase Auth Persistence adapter stores tokens only in VS Code SecretStorage. */
export function secretPersistence(secrets: SecretStorage) {
  return class SecretPersistence {
    static type = 'LOCAL';
    readonly type = 'LOCAL' as const;
    readonly _shouldAllowMigration = false;
    private listeners = new Map<string, Map<(value: any) => void, Disposable>>();
    async _isAvailable() {
      return true;
    }
    async _set(key: string, value: unknown) {
      await secrets.store('code-kanban.firebase.' + key, JSON.stringify(value));
    }
    async _get(key: string) {
      const value = await secrets.get('code-kanban.firebase.' + key);
      return value ? JSON.parse(value) : null;
    }
    async _remove(key: string) {
      await secrets.delete('code-kanban.firebase.' + key);
    }
    _addListener(key: string, listener: (value: any) => void) {
      const entries = this.listeners.get(key) ?? new Map();
      entries.set(
        listener,
        secrets.onDidChange((event) => {
          if (event.key === 'code-kanban.firebase.' + key) void this._get(key).then(listener);
        })
      );
      this.listeners.set(key, entries);
    }
    _removeListener(key: string, listener: (value: any) => void) {
      this.listeners.get(key)?.get(listener)?.dispose();
      this.listeners.get(key)?.delete(listener);
    }
  };
}
