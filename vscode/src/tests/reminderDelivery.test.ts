import { mkdtemp, rmdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { claimReminder } from '../reminderDelivery';

describe('atomic reminder delivery claims', () => {
  it('recovers an abandoned claim after its extension-host process exits', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'kanban-alarm-recovery-'));
    const release = await claimReminder(directory, 'alarm');
    const { createHash } = await import('node:crypto');
    const file = join(directory, 'reminder-deliveries', createHash('sha256').update('alarm').digest('hex') + '.json');
    const stored = JSON.parse(await readFile(file, 'utf8'));
    expect(stored.pid).toBe(process.pid);
    await writeFile(file, JSON.stringify({ ...stored, pid: 2147483647 }));
    const probe = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('no process'), { code: 'ESRCH' });
    });
    try {
      const recovered = await claimReminder(directory, 'alarm');
      expect(recovered).toBeTruthy();
      await recovered!();
    } finally {
      probe.mockRestore();
      await release!();
      await rmdir(join(directory, 'reminder-deliveries'));
      await rmdir(directory);
    }
  });
  it('does not let a repeated release delete a newer window claim', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'kanban-claim-owner-'));
    try {
      const first = await claimReminder(directory, 'same');
      await Promise.all([first!(), first!()]);
      const second = await claimReminder(directory, 'same');
      expect(second).toBeTruthy();
      await first!();
      expect(await claimReminder(directory, 'same')).toBeUndefined();
      await second!();
    } finally {
      await rmdir(join(directory, 'reminder-deliveries'));
      await rmdir(directory);
    }
  });
  it('allows only one concurrent claimant for the same occurrence', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'kanban-reminder-test-'));
    const results = await Promise.all([claimReminder(directory, 'same'), claimReminder(directory, 'same')]);
    try {
      expect(results.filter(Boolean)).toHaveLength(1);
      await results.find(Boolean)!();
      const again = await claimReminder(directory, 'same');
      expect(again).toBeTruthy();
      await again!();
    } finally {
      await rmdir(join(directory, 'reminder-deliveries'));
      await rmdir(directory);
    }
  });
});
