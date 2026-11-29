import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { NativeAlarmAudio } from '../nativeAlarmAudio';

it.skipIf(process.platform !== 'win32' || process.env.CODE_KANBAN_NATIVE_SMOKE !== '1')(
  'starts and stops the real Windows alarm player without a browser gesture',
  async () => {
    const failures: string[] = [];
    const player = new NativeAlarmAudio((message) => failures.push(message));
    try {
      expect(await player.play(fileURLToPath(new URL('../../assets/sounds/gentle-bell.wav', import.meta.url)), 1)).toBe(
        true
      );
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(failures).toEqual([]);
    } finally {
      await player.stop();
    }
  },
  20000
);
