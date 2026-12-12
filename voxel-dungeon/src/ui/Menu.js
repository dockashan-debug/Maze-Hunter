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
  checkpointNote = document.querySelector('#checkpoint-note');
  settingsInputs = Object.fromEntries(['volume', 'sensitivity'].map(id => [id, document.getElementById(id)]));
  buttons = Object.fromEntries(['start', 'continue', 'resume', 'pause-inventory', 'settings', 'restart', 'home',
    'cancel-replacement', 'confirm-replacement']
    .map(id => [id, document.getElementById(id)]));

  constructor(actions, settings, updateSettings, { signal, onPanelChange, motionPreference } = {}) {
    this.onPanelChange = onPanelChange;
    const options = { signal };
    const motion = document.querySelector('#motion-value');
    const showMotion = () => { motion.textContent = motionPreference?.matches ? 'On' : 'Off'; };
    showMotion();
    motionPreference?.addEventListener('change', showMotion, options);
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
    this.root.addEventListener('mousedown', event => {
      if (this.root.dataset.screen === 'confirm-replacement' &&
          (event.detail > 1 || !event.target.closest('.menu-actions button'))) event.preventDefault();
    }, options);
    this.root.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || this.root.dataset.screen !== 'confirm-replacement') return;
      const enabled = [this.buttons['cancel-replacement'], this.buttons['confirm-replacement']].filter(button => !button.disabled);
      const boundary = event.shiftKey ? enabled[0] : enabled.at(-1);
      if (event.target !== boundary) return;
      event.preventDefault();
      (event.shiftKey ? enabled.at(-1) : enabled[0]).focus();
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
      menu: ['Voxel Dungeon', 'Find the keys, unlock the gates, and make your way through three torchlit depths.',
        ['start', 'continue', ...(resumeUnsaved ? ['resume'] : []), 'settings']],
      'confirm-replacement': ['Start over?', message, ['cancel-replacement', 'confirm-replacement']],
      paused: ['Paused', '', ['resume', 'pause-inventory', 'settings', 'restart', 'home']],
      victory: ['You escaped', message, ['start', 'home']],
      settings: ['Settings', '', []],
      defeated: ['You fell', message, ['restart', 'home']],
    }[state];
    this.checkpoint = checkpoint;
    this.buttons.continue.disabled = status !== 'ready' || Boolean(graphicsBlocked);
    for (const id of ['start', 'resume', 'pause-inventory', 'restart', 'confirm-replacement']) {
      this.buttons[id].disabled = Boolean(graphicsBlocked);
    }
    const confirm = state === 'confirm-replacement';
    if (confirm) {
      this.root.setAttribute('role', 'alertdialog');
      this.root.setAttribute('aria-modal', 'true');
      this.root.setAttribute('aria-describedby', 'menu-copy');
    } else {
      this.root.removeAttribute('role');
      this.root.removeAttribute('aria-modal');
      this.root.removeAttribute('aria-describedby');
    }
    this.root.dataset.screen = state;
    this.root.hidden = state === 'playing' || state === 'inventory';
    this.panel.hidden = state !== 'settings';
    const statusMessage = state === 'menu' ? checkpointMessages[status] : '';
    const resumeMessage = state === 'menu' && resumeUnsaved && status === 'ready'
      ? 'Resume keeps this run. Continue loads the last saved checkpoint.' : '';
    this.error.textContent = [statusMessage, state !== 'settings' && feedback, resumeMessage].filter(Boolean).join(' ');
    this.checkpointNote.hidden = state !== 'menu' || status !== 'missing';
    this.checkpointNote.textContent = status === 'missing' ? 'No saved checkpoint' : '';
    if (!content) return;
    if (state === 'menu') {
      const accent = document.createElement('span');
      accent.textContent = 'Voxel';
      this.title.replaceChildren(accent, document.createElement('br'), 'Dungeon');
    } else this.title.textContent = content[0];
    this.copy.textContent = content[1];
    this.copy.hidden = !content[1];
    for (const [id, button] of Object.entries(this.buttons)) button.hidden = !content[2].includes(id);
    if (state !== 'menu' && content[2].length) {
      const first = content[2].find(id => !this.buttons[id].disabled);
      (this.buttons[first] ?? this.title).focus();
    }
  }
}
