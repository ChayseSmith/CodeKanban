import { spawn, type ChildProcess } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

/** Scale our bundled PCM WAVs so SoundPlayer can honor the alarm's volume. */
export function alarmWaveVolume(wave: Buffer, volume: number): Buffer {
  if (wave.toString('ascii', 0, 4) !== 'RIFF' || wave.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('Invalid alarm sound.');
  const result = Buffer.from(wave);
  let pcm = false;
  for (let offset = 12; offset + 8 <= result.length; ) {
    const tag = result.toString('ascii', offset, offset + 4);
    const size = result.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > result.length) throw new Error('Truncated alarm sound.');
    if (tag === 'fmt ') pcm = size >= 16 && result.readUInt16LE(start) === 1 && result.readUInt16LE(start + 14) === 16;
    if (tag === 'data') {
      if (!pcm || size % 2) throw new Error('Alarm sound must be 16-bit PCM.');
      const gain = Math.max(0, Math.min(100, Number.isFinite(volume) ? volume : 35)) / 100;
      for (let sample = start; sample < start + size; sample += 2)
        result.writeInt16LE(Math.round(result.readInt16LE(sample) * gain), sample);
      return result;
    }
    offset = start + size + (size % 2);
  }
  throw new Error('Alarm sound has no audio samples.');
}

// ReadLine keeps the native player alive. EOF also stops it if the extension host exits.
export const nativeAlarmScript = `$ErrorActionPreference = 'Stop'
$player = New-Object System.Media.SoundPlayer
try {
  $player.SoundLocation = $env:CODE_KANBAN_ALARM_WAV
  $player.Load()
  $player.PlayLooping()
  [Console]::Out.WriteLine('READY')
  [Console]::Out.Flush()
  [void][Console]::In.ReadLine()
} finally {
  $player.Stop()
  $player.Dispose()
}`;

export class NativeAlarmAudio {
  private process: ChildProcess | undefined;
  private request = 0;
  private current = '';
  private starting: Promise<boolean> | undefined;
  private stopping: Promise<void> = Promise.resolve();

  constructor(private readonly onFailure: (message: string) => void = () => {}) {}

  play(file: string, volume: number): Promise<boolean> {
    const key = JSON.stringify([file, volume]);
    if (this.current === key && (this.process || this.starting)) return this.starting ?? Promise.resolve(true);
    this.stop();
    this.current = key;
    const request = this.request;
    this.starting = this.start(file, volume, request).catch((error) => {
      if (request === this.request) {
        this.current = '';
        this.starting = undefined;
      }
      throw error;
    });
    return this.starting;
  }

  private async start(file: string, volume: number, request: number): Promise<boolean> {
    await this.stopping;
    if (request !== this.request) return false;
    const directory = await mkdtemp(path.join(tmpdir(), 'code-kanban-alarm-'));
    const cleanup = () => {
      void unlink(path.join(directory, 'alarm.wav'))
        .catch(() => undefined)
        .then(() => rmdir(directory))
        .catch(() => undefined);
    };
    try {
      const wave = alarmWaveVolume(await readFile(file), volume);
      const playbackFile = path.join(directory, 'alarm.wav');
      await writeFile(playbackFile, wave);
      if (request !== this.request) {
        cleanup();
        return false;
      }
      const executable = path.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      );
      const child = spawn(
        executable,
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          Buffer.from(nativeAlarmScript, 'utf16le').toString('base64'),
        ],
        {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, CODE_KANBAN_ALARM_WAV: playbackFile },
        }
      );
      this.process = child;
      return await new Promise<boolean>((resolve, reject) => {
        let ready = false;
        let output = '';
        let errors = '';
        const timeout = setTimeout(() => {
          child.kill();
          reject(new Error('Native audio player did not start in time.'));
        }, 15000);
        child.stdout!.on('data', (data: Buffer) => {
          output += data.toString();
          if (output.includes('READY') && !ready) {
            ready = true;
            clearTimeout(timeout);
            resolve(request === this.request);
          }
        });
        child.stderr!.on('data', (data: Buffer) => {
          errors = (errors + data.toString()).slice(-2000);
        });
        child.stdin!.on('error', () => {});
        child.once('error', (error) => {
          if (this.process === child) {
            this.process = undefined;
            this.current = '';
          }
          clearTimeout(timeout);
          cleanup();
          reject(error);
        });
        child.once('exit', (code) => {
          clearTimeout(timeout);
          cleanup();
          if (this.process === child) {
            this.process = undefined;
            this.current = '';
          }
          if (!ready) reject(new Error(errors || `Native audio player exited (${code}).`));
          else if (request === this.request) this.onFailure(errors || 'Native audio player stopped unexpectedly.');
        });
      });
    } catch (error) {
      cleanup();
      throw error;
    }
  }

  stop() {
    this.request++;
    this.current = '';
    this.starting = undefined;
    const child = this.process;
    this.process = undefined;
    if (child) {
      const stopped = new Promise<void>((resolve) => {
        // Attach before closing stdin: the helper can exit immediately on EOF.
        child.once('exit', () => {
          clearTimeout(timeout);
          resolve();
        });
        const timeout = setTimeout(() => child.kill(), 2000);
        timeout.unref();
        child.stdin?.end();
      });
      this.stopping = Promise.all([this.stopping, stopped]).then(() => undefined);
    }
    return this.stopping;
  }
}
