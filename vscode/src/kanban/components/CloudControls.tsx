import * as React from 'react';
import { atom, useAtom } from 'jotai';
import type { CloudInfo } from '../../cloud/types';
import { vscode } from '../../vscode';
const cloudAtom = atom<CloudInfo | undefined>(undefined);
export const useCloudInfo = () => useAtom(cloudAtom);
export function CloudControls() {
  const [cloud] = useCloudInfo();
  if (!cloud) return null;
  const send = (action: string) => vscode.postMessage({ type: 'cloud-action', action });
  return (
    <section
      aria-label="Cloud sync"
      style={{
        padding: '8px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '8px',
        alignItems: 'center',
        background: 'var(--card-background-color)',
        color: 'var(--text-color)',
      }}
    >
      {cloud.canMigrate && (
        <button type="button" onClick={() => vscode.postMessage({ type: 'cloud-migrate' })}>
          Migrate to cloud
        </button>
      )}
      {!cloud.canMigrate && !cloud.cloud && cloud.readonly && (
        <button type="button" onClick={() => vscode.postMessage({ type: 'cloud-open-board' })}>
          Open cloud board
        </button>
      )}
      <button type="button" onClick={() => send('account')}>
        {cloud.email ?? 'Cloud sign in'}
      </button>
      <button type="button" disabled={!cloud.email} onClick={() => send('sync')}>
        Sync
      </button>
      <button type="button" disabled={!cloud.email} onClick={() => send('open')}>
        Cloud boards
      </button>
      <small role="status">
        {cloud.status}
        {cloud.pending ? ` · ${cloud.pending} pending changes` : ''}
        {cloud.readonly ? ' · Read only' : ''}
      </small>
    </section>
  );
}
