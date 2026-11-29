import { NativeAlarmAudio } from './nativeAlarmAudio';
import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';

export const alarmSounds = [
  'gentle-bell',
  'wind-chimes',
  'soft-piano',
  'woodblock',
  'digital-pulse',
  'warm-gong',
  'rising-drops',
] as const;
export type AlarmAction = 'snooze' | 'dismiss';
type Alarm = { id: string; title: string; board: string; at: string; minutes: number; preview?: boolean };
type Entry = Alarm & { respond: (action: AlarmAction) => Promise<boolean> };

/** One retained audio player for all active alarms; closing the tab does not acknowledge them. */
export class AlarmPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private entries = new Map<string, Entry>();
  private disposed = false;
  private reopening: ReturnType<typeof setTimeout> | undefined;
  private busy = new Set<string>();

  private silenced = false;
  private nativeAudio: NativeAlarmAudio | undefined;
  private audioRequest = 0;

  constructor(private readonly extensionUri: vscode.Uri) {
    if (process.platform === 'win32' && extensionUri.scheme === 'file')
      this.nativeAudio = new NativeAlarmAudio((message) => this.audioStatus('error', message));
  }

  private audioStatus(state: string, message?: string) {
    void this.panel?.webview.postMessage({ type: 'audio-status', state, message });
  }

  private async playNative(sound: string, volume: number) {
    if (!this.nativeAudio) return;
    const request = ++this.audioRequest;
    if (!this.entries.size || this.silenced || volume === 0) {
      this.nativeAudio.stop();
      this.audioStatus('silenced', this.silenced ? 'Sound silenced. Alarms still need a response.' : 'Sound is off.');
      return;
    }
    this.audioStatus('starting');
    try {
      const file = vscode.Uri.joinPath(this.extensionUri, 'assets', 'sounds', `${sound}.wav`).fsPath;
      if (await this.nativeAudio.play(file, volume)) {
        if (request === this.audioRequest) this.audioStatus('playing');
      }
    } catch (error) {
      if (request === this.audioRequest)
        this.audioStatus('error', `Windows audio could not start: ${String(error)}. Select Play sound to retry.`);
    }
  }

  show(alarm: Alarm, respond: Entry['respond']) {
    if (!this.entries.has(alarm.id)) this.silenced = false;
    this.entries.set(alarm.id, { ...alarm, respond });
    this.reveal();
  }

  remove(id: string) {
    this.entries.delete(id);
    if (this.entries.size) this.update();
    else {
      this.audioRequest++;
      this.nativeAudio?.stop();
      this.panel?.dispose();
      this.panel = undefined;
    }
  }

  reveal() {
    if (this.disposed) return;
    if (!this.panel) {
      const panel = vscode.window.createWebviewPanel(
        'code-kanban.alarms',
        'Code Kanban Alarm',
        vscode.ViewColumn.Active,
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [
            vscode.Uri.joinPath(this.extensionUri, 'assets'),
            vscode.Uri.joinPath(this.extensionUri, 'media'),
          ],
        }
      );
      this.panel = panel;
      panel.onDidDispose(() => {
        if (this.panel === panel) this.panel = undefined;
        if (!this.disposed && this.entries.size) this.reopening = setTimeout(() => this.reveal(), 250);
      });
      panel.webview.onDidReceiveMessage(async (message: unknown) => {
        if (!message || typeof message !== 'object') return;
        const { action, id, sound, volume, silenced } = message as {
          action?: string;
          id?: string;
          sound?: string;
          volume?: number;
          silenced?: boolean;
        };
        if (action === 'audio' && this.nativeAudio) {
          if (
            !alarmSounds.some((item) => item === sound) ||
            typeof volume !== 'number' ||
            !Number.isFinite(volume) ||
            volume < 0 ||
            volume > 100 ||
            typeof silenced !== 'boolean'
          )
            return;
          this.silenced = silenced;
          await this.playNative(sound!, volume);
          return;
        }
        if (action === 'settings') {
          if (
            !alarmSounds.some((item) => item === sound) ||
            typeof volume !== 'number' ||
            !Number.isFinite(volume) ||
            volume < 0 ||
            volume > 100
          )
            return;
          try {
            const config = vscode.workspace.getConfiguration();
            await config.update('code-kanban.alarm-sound', sound, vscode.ConfigurationTarget.Global);
            await config.update('code-kanban.alarm-volume', volume, vscode.ConfigurationTarget.Global);
          } catch (error) {
            void vscode.window.showErrorMessage(`Could not save alarm settings: ${String(error)}`);
          }
          return;
        }
        if (action === 'ready') {
          this.update();
          return;
        }
        if (action !== 'snooze' && action !== 'dismiss') return;
        if (typeof id !== 'string' || this.busy.has(id)) return;
        const entry = this.entries.get(id);
        if (!entry) return;
        this.busy.add(id);
        try {
          if (await entry.respond(action)) this.remove(id);
        } catch (error) {
          void vscode.window.showErrorMessage(`Could not save alarm response: ${String(error)}. Please try again.`);
        } finally {
          this.busy.delete(id);
        }
      });
      panel.webview.html = this.html(panel.webview);
    }
    this.panel.reveal(undefined, false);
    this.update();
  }

  private update() {
    const config = vscode.workspace.getConfiguration();
    const selected = config.get<string>('code-kanban.alarm-sound') ?? 'gentle-bell';
    const sound = alarmSounds.find((item) => item === selected) ?? 'gentle-bell';
    const volume = config.get<number>('code-kanban.alarm-volume') ?? 35;
    void this.panel?.webview.postMessage({
      type: 'alarms',
      nativeAudio: Boolean(this.nativeAudio),
      alarms: [...this.entries.values()].map(({ respond: _respond, ...alarm }) => alarm),
      sound,
      volume: Math.max(0, Math.min(100, Number.isFinite(volume) ? volume : 35)),
    });
    void this.playNative(sound, Math.max(0, Math.min(100, Number.isFinite(volume) ? volume : 35)));
  }

  private html(webview: vscode.Webview) {
    const uri = (folder: string, file: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, folder, file)).toString();
    const nonce = randomUUID();
    const theme = vscode.workspace.getConfiguration().get<string>('code-kanban.theme') ?? 'system';
    const themeFile = theme === 'dark' || theme === 'light' ? `${theme}.css` : 'system.css';
    const sounds = Object.fromEntries(alarmSounds.map((sound) => [sound, uri('assets/sounds', `${sound}.wav`)]));
    return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
      <link rel="stylesheet" href="${uri('assets/css', 'main.css')}">
      <link rel="stylesheet" href="${uri('assets/css', themeFile)}">
      <link rel="stylesheet" href="${uri('media', 'alarm.css')}">
      <title>Code Kanban Alarm</title></head><body>
      <main><div class="bell" aria-hidden="true">&#128276;</div><h1>Reminder alarm</h1>
      <p>Alarms stay active until you snooze or dismiss them.</p>
      <div id="alarms" aria-live="polite"></div>
      <section class="sound-controls" aria-label="Alarm sound">
      <label>Sound <select id="sound">${alarmSounds.map((sound) => `<option value="${sound}">${sound.replaceAll('-', ' ')}</option>`).join('')}</select></label>
      <label>Volume <input id="volume" type="range" min="0" max="100" value="35"></label>
      <button id="play" type="button">Play sound</button>
      <button id="mute" type="button">Silence sound</button>
      <p id="audio-status" role="status"></p>
      </section></main>
      <script nonce="${nonce}" id="sound-data" type="application/json">${JSON.stringify(sounds)}</script>
      <script nonce="${nonce}" src="${uri('media', 'alarm.js')}"></script></body></html>`;
  }

  stopAudio(): Promise<void> {
    return Promise.resolve(this.nativeAudio?.stop());
  }

  dispose() {
    this.disposed = true;
    this.audioRequest++;
    this.nativeAudio?.stop();
    clearTimeout(this.reopening);
    this.entries.clear();
    this.panel?.dispose();
    this.panel = undefined;
  }
}
