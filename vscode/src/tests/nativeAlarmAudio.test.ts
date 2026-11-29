import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { NativeAlarmAudio, alarmWaveVolume } from '../nativeAlarmAudio';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
const file = new URL('../../assets/sounds/gentle-bell.wav', import.meta.url);
const createChild = (fail = false) => {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  });
  child.stdin.on('finish', () => child.emit('exit', 0));
  queueMicrotask(() => {
    if (fail) {
      child.stderr.write('Audio unavailable');
      child.emit('exit', 1);
    } else child.stdout.write('READY\r\n');
  });
  return child;
};
let player: NativeAlarmAudio | undefined;
afterEach(() => {
  player?.stop();
  player = undefined;
  vi.clearAllMocks();
});

describe('native alarm playback', () => {
  it('starts automatically using a hidden helper, shares playback, and stops on EOF', async () => {
    let child: ReturnType<typeof createChild>;
    vi.mocked(spawn).mockImplementation(() => (child = createChild()) as never);
    player = new NativeAlarmAudio();
    const { fileURLToPath } = await import('node:url');
    expect(await player.play(fileURLToPath(file), 35)).toBe(true);
    expect(await player.play(fileURLToPath(file), 35)).toBe(true);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledWith(
      expect.stringContaining('powershell.exe'),
      expect.arrayContaining(['-NoProfile', '-NonInteractive', '-EncodedCommand']),
      expect.objectContaining({
        windowsHide: true,
        env: expect.objectContaining({ CODE_KANBAN_ALARM_WAV: expect.stringContaining('alarm.wav') }),
      })
    );
    player.stop();
    expect(child!.stdin.writableEnded).toBe(true);
  });
  it('reports a startup failure and permits a fresh retry', async () => {
    vi.mocked(spawn)
      .mockImplementationOnce(() => createChild(true) as never)
      .mockImplementation(() => createChild() as never);
    player = new NativeAlarmAudio();
    const { fileURLToPath } = await import('node:url');
    await expect(player.play(fileURLToPath(file), 35)).rejects.toThrow('Audio unavailable');
    expect(await player.play(fileURLToPath(file), 35)).toBe(true);
    expect(spawn).toHaveBeenCalledTimes(2);
  });
  it('does not launch a helper when stopped during sound preparation', async () => {
    vi.mocked(spawn).mockImplementation(() => createChild() as never);
    player = new NativeAlarmAudio();
    const { fileURLToPath } = await import('node:url');
    const started = player.play(fileURLToPath(file), 35);
    player.stop();
    expect(await started).toBe(false);
    expect(spawn).not.toHaveBeenCalled();
  });
  it('scales samples for volume without modifying the original WAV', () => {
    const source = readFileSync(file);
    const half = alarmWaveVolume(source, 50);
    const silent = alarmWaveVolume(source, 0);
    expect(half.subarray(0, 44)).toEqual(source.subarray(0, 44));
    let originalEnergy = 0;
    let quietEnergy = 0;
    for (let offset = 44; offset < source.length; offset += 2) {
      originalEnergy += source.readInt16LE(offset) ** 2;
      quietEnergy += half.readInt16LE(offset) ** 2;
    }
    expect(Math.sqrt(quietEnergy / originalEnergy)).toBeCloseTo(0.5, 3);
    expect(silent.subarray(44).every((byte) => byte === 0)).toBe(true);
    expect(source.equals(readFileSync(file))).toBe(true);
  });
});
