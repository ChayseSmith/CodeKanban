import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
import * as path from 'node:path';

async function ownerOf(file: string): Promise<{ pid?: number; token?: string }> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return {};
  } // A competing writer may not have finished its exclusive file yet.
}

/** Atomic occurrence claim shared by VS Code windows using this extension storage. */
export async function claimReminder(
  storagePath: string,
  occurrence: string
): Promise<(() => Promise<void>) | undefined> {
  const directory = path.join(storagePath, 'reminder-deliveries');
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${createHash('sha256').update(occurrence).digest('hex')}.json`);
  const token = randomUUID();
  try {
    await writeFile(file, JSON.stringify({ claimedAt: new Date().toISOString(), pid: process.pid, token }), {
      flag: 'wx',
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      // Alarm reminders remain unacknowledged in the board. Recover their claims after
      // an extension-host crash, but never take a claim from a living process.
      const owner = await ownerOf(file);
      if (!Number.isInteger(owner.pid) || owner.pid! <= 0) return undefined;
      try {
        process.kill(owner.pid!, 0);
        return undefined;
      } catch (probeError) {
        if ((probeError as NodeJS.ErrnoException).code !== 'ESRCH') return undefined;
      }
      const recoveryFile = `${file}.recover`;
      try {
        await writeFile(recoveryFile, '', { flag: 'wx' });
      } catch (recoveryError) {
        if ((recoveryError as NodeJS.ErrnoException).code === 'EEXIST') return undefined;
        throw recoveryError;
      }
      try {
        const current = await ownerOf(file);
        if (current.pid !== owner.pid || current.token !== owner.token) return undefined;
        await unlink(file);
        return await claimReminder(storagePath, occurrence);
      } finally {
        await unlink(recoveryFile).catch(() => undefined);
      }
    }
    throw error;
  }
  let released: Promise<void> | undefined;
  return () =>
    (released ??= (async () => {
      // A delayed or repeated release must never delete a newer window's claim.
      const owner = await ownerOf(file);
      if (owner.token === token) await unlink(file).catch(() => undefined);
    })());
}
