import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlarmPanel, alarmSounds } from '../alarmPanel';
import * as mock from './vscodeMock';

const { nativePlay, nativeStop } = vi.hoisted(() => ({ nativePlay: vi.fn(async () => true), nativeStop: vi.fn() }));

describe('persistent alarm panel', () => {
  let alarms: AlarmPanel;
  const alarm = {
    id: 'one',
    title: '<script>unsafe</script>',
    board: 'Board',
    at: '2026-10-30T12:00:00Z',
    minutes: 10,
  };
  const panel = () => mock.window.createWebviewPanel.mock.results.at(-1)!.value;
  const send = (message: unknown) => panel().webview.onDidReceiveMessage.mock.calls[0][0](message);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    for (const key of Object.keys(mock.configuration)) delete mock.configuration[key];
    alarms = new AlarmPanel(mock.Uri.file('/extension') as never);
  });
  afterEach(() => {
    alarms.dispose();
    vi.useRealTimers();
  });

  it('bundles seven sounds, restricts resource access, and sends titles as data', () => {
    alarms.show(alarm, vi.fn());
    expect(alarmSounds).toHaveLength(7);
    expect(new Set(alarmSounds).size).toBe(7);
    for (const sound of alarmSounds) expect(panel().webview.html).toContain(`${sound}.wav`);
    expect(panel().webview.html).toContain("default-src 'none'");
    expect(panel().webview.html).not.toContain(alarm.title);
    expect(panel().webview.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        sound: 'gentle-bell',
        volume: 35,
        alarms: [alarm],
      })
    );
  });
  it('reopens a closed tab without acknowledging and stops reopening after disposal', async () => {
    const respond = vi.fn();
    alarms.show(alarm, respond);
    panel().dispose();
    await vi.advanceTimersByTimeAsync(250);
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(2);
    expect(respond).not.toHaveBeenCalled();
    alarms.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(2);
  });
  it('keeps a failed response active and closes only after a successful retry', async () => {
    const respond = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(true);
    alarms.show(alarm, respond);
    await send({ id: 'one', action: 'dismiss' });
    expect(panel().dispose).not.toHaveBeenCalled();
    expect(mock.window.showErrorMessage).toHaveBeenCalled();
    await send({ id: 'one', action: 'dismiss' });
    expect(panel().dispose).toHaveBeenCalled();
  });
  it('shares one panel for multiple alarms and ignores untrusted responses', async () => {
    const respond = vi.fn(async () => true);
    alarms.show(alarm, respond);
    alarms.show({ ...alarm, id: 'two' }, respond);
    await send({ action: 'dismiss', id: 'missing' });
    await send({ action: 'delete', id: 'one' });
    expect(respond).not.toHaveBeenCalled();
    await send({ action: 'snooze', id: 'one' });
    expect(respond).toHaveBeenCalledWith('snooze');
    expect(mock.window.createWebviewPanel).toHaveBeenCalledTimes(1);
    expect(panel().dispose).not.toHaveBeenCalled();
  });
  it.skipIf(process.platform !== 'win32')(
    'starts native sound without a webview click and stops it after dismissal',
    async () => {
      alarms.show(
        alarm,
        vi.fn(async () => true)
      );
      expect(nativePlay).toHaveBeenCalledWith(expect.stringContaining('gentle-bell.wav'), 35);
      expect(panel().webview.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'alarms', nativeAudio: true })
      );
      await send({ id: 'one', action: 'dismiss' });
      expect(nativeStop).toHaveBeenCalled();
    }
  );
  it.skipIf(process.platform !== 'win32')(
    'routes mute and volume commands to native sound and unmutes for a new alarm',
    async () => {
      alarms.show(alarm, vi.fn());
      await send({ action: 'audio', sound: 'warm-gong', volume: 42, silenced: false });
      expect(nativePlay).toHaveBeenLastCalledWith(expect.stringContaining('warm-gong.wav'), 42);
      await send({ action: 'audio', sound: 'warm-gong', volume: 42, silenced: true });
      expect(nativeStop).toHaveBeenCalled();
      nativePlay.mockClear();
      alarms.show({ ...alarm, id: 'two' }, vi.fn());
      expect(nativePlay).toHaveBeenCalled();
    }
  );
  it('validates settings messages and saves valid sound preferences', async () => {
    alarms.show(alarm, vi.fn());
    await send({ action: 'settings', sound: '../../other', volume: 50 });
    expect(mock.configuration['code-kanban.alarm-sound']).toBeUndefined();
    await send({ action: 'settings', sound: 'warm-gong', volume: 120 });
    expect(mock.configuration['code-kanban.alarm-sound']).toBeUndefined();
    await send({ action: 'settings', sound: 'warm-gong', volume: 42 });
    expect(mock.configuration['code-kanban.alarm-sound']).toBe('warm-gong');
    expect(mock.configuration['code-kanban.alarm-volume']).toBe(42);
  });
});

vi.mock('../nativeAlarmAudio', () => ({
  NativeAlarmAudio: class {
    play = nativePlay;
    stop = nativeStop;
  },
}));
