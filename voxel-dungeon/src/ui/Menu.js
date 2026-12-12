const checkpointMessages = {
  corrupt: 'The saved run is damaged and could not be loaded.',
  unsupported: 'This saved run requires a different game version.',
  unavailable: 'The browser could not access the saved run.',
};

export class Menu {
  root = document.querySelector('#menu');
  title = document.querySelector('#menu-title');
  copy = document.querySelector('#menu-copy');
  error = document.querySelector('#menu-error');
  panel = document.querySelector('#settings-panel');
  settingsInputs = Object.fromEntries(['volume', 'sensitivity'].map(id => [id, document.getElementById(id)]));
  buttons = Object.fromEntries(['start', 'continue', 'resume', 'restart', 'settings', 'home',
    'cancel-replacement', 'confirm-replacement']
    .map(id => [id, document.getElementById(id)]));

  constructor(actions, settings, updateSettings, { signal, onPanelChange } = {}) {
    this.onPanelChange = onPanelChange;
    const options = { signal };
    for (const [id, action] of Object.entries(actions)) {
      this.buttons[id].addEventListener('click', action, options);
    }
    for (const [id, input] of Object.entries(this.settingsInputs)) {
      const output = document.getElementById(`${id}-value`);
      const setLabel = () => { output.value = `${Math.round(Number(input.value) * 100)}%`; };
      input.value = settings[id];
      setLabel();
      input.addEventListener('input', () => {
        setLabel();
        updateSettings(id, Number(input.value));
      }, options);
    }
    document.querySelector('#settings-back').addEventListener('click', () => {
      this.show(this.previous, '', this.checkpoint);
      this.buttons.settings.focus();
      this.onPanelChange?.();
    }, options);
  }

  openSettings(state) {
    this.previous = state;
    this.show('settings', '', this.checkpoint);
    this.settingsInputs.volume.focus();
    this.onPanelChange?.();
  }

  show(state, message = '', checkpoint = {}) {
    const { status = 'missing', feedback, resumeUnsaved, graphicsBlocked } = checkpoint;
    const content = {
      menu: ['Voxel Dungeon', 'Find your way through the torchlit ruins.',
        ['start', 'continue', ...(resumeUnsaved ? ['resume'] : []), 'settings']],
      'confirm-replacement': ['Start over?', message, ['cancel-replacement', 'confirm-replacement']],
      paused: ['Paused', 'Your descent can wait.', ['resume', 'restart', 'settings', 'home']],
      victory: ['You escaped', message, ['start', 'home']],
      settings: ['Settings', '', []],
      defeated: ['You fell', message, ['restart', 'home']],
    }[state];
    this.checkpoint = checkpoint;
    this.buttons.continue.disabled = status !== 'ready' || Boolean(graphicsBlocked);
    for (const id of ['start', 'resume', 'restart', 'confirm-replacement']) {
      this.buttons[id].disabled = Boolean(graphicsBlocked);
    }
    this.root.hidden = state === 'playing' || state === 'inventory';
    this.panel.hidden = state !== 'settings';
    const statusMessage = state === 'menu' ? checkpointMessages[status] : '';
    const resumeMessage = state === 'menu' && resumeUnsaved && status === 'ready'
      ? 'Resume keeps this run. Continue loads the last saved checkpoint.' : '';
    this.error.textContent = [statusMessage, state !== 'settings' && feedback, resumeMessage].filter(Boolean).join(' ');
    if (!content) return;
    if (state === 'menu') {
      const accent = document.createElement('span');
      accent.textContent = 'Voxel';
      this.title.replaceChildren(accent, document.createElement('br'), 'Dungeon');
    } else this.title.textContent = content[0];
    this.title.classList.toggle('compact', state !== 'menu');
    this.copy.textContent = content[1];
    this.copy.hidden = !content[1];
    for (const [id, button] of Object.entries(this.buttons)) button.hidden = !content[2].includes(id);
    if (state !== 'menu' && content[2].length) this.buttons[content[2][0]].focus();
  }
}
