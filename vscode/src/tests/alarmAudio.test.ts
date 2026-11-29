import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import { alarmSounds } from '../alarmPanel';

const script = readFileSync(new URL('../../media/alarm.js', import.meta.url), 'utf8');
const setup = (blocked = false) => {
  const dom = new JSDOM(
    `<div id="sound-data">${JSON.stringify(Object.fromEntries(alarmSounds.map((sound) => [sound, `${sound}.wav`])))}</div>
    <select id="sound">${alarmSounds.map((sound) => `<option>${sound}</option>`).join('')}</select>
    <input id="volume" value="35"><div id="audio-status"></div><div id="alarms"></div><button id="play"></button><button id="mute"></button>`,
    { runScripts: 'outside-only' }
  );
  const audio = {
    loop: false,
    src: '',
    volume: 0,
    play: vi.fn(() => (blocked ? Promise.reject(new Error('autoplay blocked')) : Promise.resolve())),
    pause: vi.fn(),
  };
  const postMessage = vi.fn();
  Object.assign(dom.window, {
    Audio: function () {
      return audio;
    },
    acquireVsCodeApi: () => ({ postMessage }),
  });
  dom.window.eval(script);
  const send = (ids: string[], volume = 35, nativeAudio = false) =>
    dom.window.dispatchEvent(
      new dom.window.MessageEvent('message', {
        data: {
          type: 'alarms',
          nativeAudio,
          sound: 'gentle-bell',
          volume,
          alarms: ids.map((id) => ({
            id,
            title: '<img src=x onerror=alert(1)>',
            board: 'Board',
            at: '2026-10-30T12:00:00Z',
            minutes: 10,
          })),
        },
      })
    );
  return { dom, audio, postMessage, send };
};

describe('alarm sound playback', () => {
  it('loops one player for overlapping alarms, renders titles safely, and posts explicit responses', () => {
    const { dom, audio, postMessage, send } = setup();
    try {
      send(['one', 'two']);
      expect(audio.loop).toBe(true);
      expect(audio.src).toBe('gentle-bell.wav');
      expect(audio.volume).toBe(0.35);
      expect(dom.window.document.querySelector('img')).toBeNull();
      dom.window.document.querySelector('article button')!.click();
      expect(postMessage).toHaveBeenCalledWith({ action: 'snooze', id: 'one' });
      send([]);
      expect(audio.pause).toHaveBeenCalled();
    } finally {
      dom.window.close();
    }
  });
  it('silences the current alarm but plays for a newly arriving alarm', () => {
    const { dom, audio, send } = setup();
    try {
      send(['one']);
      dom.window.document.getElementById('mute')!.click();
      expect(audio.pause).toHaveBeenCalled();
      const plays = audio.play.mock.calls.length;
      send(['one']);
      expect(audio.play).toHaveBeenCalledTimes(plays);
      send(['one', 'two']);
      expect(audio.play).toHaveBeenCalledTimes(plays + 1);
    } finally {
      dom.window.close();
    }
  });
  it('shows an actionable fallback when autoplay is blocked and supports a manual retry', async () => {
    const { dom, audio, send } = setup(true);
    try {
      send(['one']);
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(dom.window.document.getElementById('audio-status')!.textContent).toContain('Select Play sound');
      audio.play.mockResolvedValueOnce(undefined);
      dom.window.document.getElementById('play')!.click();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(dom.window.document.getElementById('audio-status')!.textContent).toContain('Sound repeats');
    } finally {
      dom.window.close();
    }
  });
  it('uses native playback messages instead of browser autoplay in Windows mode', () => {
    const { dom, audio, postMessage, send } = setup(true);
    try {
      send(['one'], 35, true);
      expect(audio.play).not.toHaveBeenCalled();
      expect(postMessage).toHaveBeenCalledWith({ action: 'audio', sound: 'gentle-bell', volume: 35, silenced: false });
      dom.window.document.getElementById('mute')!.click();
      expect(postMessage).toHaveBeenLastCalledWith({
        action: 'audio',
        sound: 'gentle-bell',
        volume: 35,
        silenced: true,
      });
      dom.window.dispatchEvent(
        new dom.window.MessageEvent('message', { data: { type: 'audio-status', state: 'playing' } })
      );
      expect(dom.window.document.getElementById('audio-status')!.textContent).toContain('automatically');
    } finally {
      dom.window.close();
    }
  });
  it('does not play audio at zero volume', () => {
    const { dom, audio, send } = setup();
    try {
      send(['one'], 0);
      expect(audio.play).not.toHaveBeenCalled();
    } finally {
      dom.window.close();
    }
  });
  it('ships seven distinct valid PCM WAV files with audible samples and quiet loop boundaries', () => {
    const hashes = new Set<string>();
    for (const sound of alarmSounds) {
      const wav = readFileSync(new URL(`../../assets/sounds/${sound}.wav`, import.meta.url));
      expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
      expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
      expect(wav.readUInt16LE(20)).toBe(1);
      expect(wav.readUInt16LE(34)).toBe(16);
      expect(wav.subarray(44).some((byte) => byte !== 0)).toBe(true);
      expect(wav.subarray(-22050).every((byte) => byte === 0)).toBe(true);
      hashes.add(createHash('sha256').update(wav).digest('hex'));
    }
    expect(hashes.size).toBe(7);
  });
});
