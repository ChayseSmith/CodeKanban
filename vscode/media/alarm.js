/* Runs only inside the alarm webview. All sound assets are bundled locally. */
const vscode = acquireVsCodeApi();
const sounds = JSON.parse(document.getElementById('sound-data').textContent);
const audio = new Audio();
audio.loop = true;
const sound = document.getElementById('sound');
const volume = document.getElementById('volume');
const status = document.getElementById('audio-status');
let silenced = false;
let nativeAudio = false;
let initialized = false;
let playingSound;
let ids = new Set();
let playbackAttempt = 0;

async function play() {
  const attempt = ++playbackAttempt;
  if (nativeAudio) {
    audio.pause();
    vscode.postMessage({ action: 'audio', sound: sound.value, volume: Number(volume.value), silenced });
    return;
  }
  if (!ids.size || silenced || Number(volume.value) === 0) {
    audio.pause();
    status.textContent = silenced ? 'Sound silenced. Alarms still need a response.' : 'Sound is off.';
    return;
  }
  audio.volume = Number(volume.value) / 100;
  if (playingSound !== sound.value) {
    audio.src = sounds[sound.value];
    playingSound = sound.value;
  }
  try {
    await audio.play();
    if (attempt === playbackAttempt) status.textContent = 'Sound repeats until you respond or silence it.';
  } catch {
    if (attempt === playbackAttempt)
      status.textContent = 'Sound could not start automatically. Select Play sound to enable it.';
  }
}

window.addEventListener('message', ({ data }) => {
  if (data.type === 'audio-status') {
    if (!nativeAudio) return;
    status.textContent =
      data.state === 'playing'
        ? 'Sound repeats automatically until you respond or silence it.'
        : data.state === 'starting'
          ? 'Starting alarm sound…'
          : data.message || 'Sound is off.';
    return;
  }
  if (data.type !== 'alarms') return;
  nativeAudio = Boolean(data.nativeAudio);
  const nextIds = new Set(data.alarms.map((alarm) => alarm.id));
  if ([...nextIds].some((id) => !ids.has(id))) silenced = false;
  ids = nextIds;
  if (!initialized) {
    sound.value = data.sound;
    volume.value = String(data.volume);
    initialized = true;
  }
  const container = document.getElementById('alarms');
  container.replaceChildren();
  for (const alarm of data.alarms) {
    const row = document.createElement('article');
    const title = document.createElement('h2');
    title.textContent = alarm.title;
    const detail = document.createElement('p');
    detail.textContent = `${alarm.board} · ${new Date(alarm.at).toLocaleString()}`;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const choices = [
      ['snooze', `Snooze ${alarm.minutes} min`],
      ['dismiss', 'Dismiss'],
    ];
    for (const [action, label] of alarm.preview ? choices.slice(1) : choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => vscode.postMessage({ action, id: alarm.id }));
      actions.append(button);
    }
    row.append(title, detail, actions);
    container.append(row);
  }
  void play();
});
sound.addEventListener('change', () => {
  silenced = false;
  vscode.postMessage({ action: 'settings', sound: sound.value, volume: Number(volume.value) });
  void play();
});
volume.addEventListener('input', () => {
  void play();
});
volume.addEventListener('change', () =>
  vscode.postMessage({ action: 'settings', sound: sound.value, volume: Number(volume.value) })
);
document.getElementById('play').addEventListener('click', () => {
  silenced = false;
  void play();
});
document.getElementById('mute').addEventListener('click', () => {
  silenced = true;
  void play();
});
window.addEventListener('pagehide', () => audio.pause());
vscode.postMessage({ action: 'ready' });
