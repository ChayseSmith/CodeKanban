import { spawn } from 'node:child_process';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const moduleUrl = new URL('../reminderDelivery.ts', import.meta.url).href;
// Each helper is a separate extension-host equivalent, holding its claim until stdin closes.
const script = `import { claimReminder } from ${JSON.stringify(moduleUrl)};
const release = await claimReminder(process.argv[1], 'shared-alarm');
console.log(release ? 'OWNER' : 'SUPPRESSED');
if (release) { process.stdin.resume(); process.stdin.once('end', async () => { await release(); process.exit(0); }); }
`;
function launch(directory: string) {
  const child = spawn(
    process.execPath,
    ['--experimental-strip-types', '--input-type=module', '-e', script, directory],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
  );
  let errors = '';
  child.stderr.on('data', (data) => {
    errors += data.toString();
  });
  const ended = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const result = new Promise<string>((resolve, reject) => {
    let output = '';
    child.stdout.on('data', (data) => {
      output += data.toString();
      if (output.includes('\n')) resolve(output.trim());
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code || !output) reject(new Error(errors || 'Claim helper exited unexpectedly'));
    });
  });
  return { child, result, ended };
}

describe('cross-window reminder ownership in independent processes', () => {
  it('allows one of four simultaneous windows to ring, then hands off after the owner exits', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'kanban-multi-window-'));
    const workers = Array.from({ length: 4 }, () => launch(directory));
    try {
      const results = await Promise.all(workers.map((worker) => worker.result));
      expect(results.filter((result) => result === 'OWNER')).toHaveLength(1);
      expect(results.filter((result) => result === 'SUPPRESSED')).toHaveLength(3);
      const owner = workers[results.indexOf('OWNER')];
      owner.child.stdin.end();
      await owner.ended;
      const replacement = launch(directory);
      workers.push(replacement);
      expect(await replacement.result).toBe('OWNER');
    } finally {
      for (const worker of workers) worker.child.stdin.end();
      await Promise.all(workers.map((worker) => worker.ended));
      await rmdir(join(directory, 'reminder-deliveries'));
      await rmdir(directory);
    }
  }, 20000);
  it('recovers ownership after the delivering process crashes, without a second live owner', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'kanban-multi-crash-'));
    const owner = launch(directory);
    const workers = [owner];
    try {
      expect(await owner.result).toBe('OWNER');
      const suppressed = launch(directory);
      workers.push(suppressed);
      expect(await suppressed.result).toBe('SUPPRESSED');
      owner.child.kill();
      await owner.ended;
      const replacement = launch(directory);
      workers.push(replacement);
      expect(await replacement.result).toBe('OWNER');
    } finally {
      for (const worker of workers) worker.child.stdin.end();
      await Promise.all(workers.map((worker) => worker.ended));
      await rmdir(join(directory, 'reminder-deliveries'));
      await rmdir(directory);
    }
  }, 20000);
});
