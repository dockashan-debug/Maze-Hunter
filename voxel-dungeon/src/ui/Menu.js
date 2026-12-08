export class Menu {
  root = document.querySelector('#menu');
  title = document.querySelector('#menu-title');
  copy = document.querySelector('#menu-copy');
  error = document.querySelector('#menu-error');
  panel = document.querySelector('#settings-panel');
  settingsInputs = Object.fromEntries(['volume', 'sensitivity'].map(id => [id, document.getElementById(id)]));
  buttons = Object.fromEntries(['start', 'continue', 'resume', 'restart', 'settings', 'home']
    .map(id => [id, document.getElementById(id)]));

  constructor(actions, settings, updateSettings) {
    for (const [id, action] of Object.entries(actions)) {
      this.buttons[id].addEventListener('click', action);
    }
    for (const [id, input] of Object.entries(this.settingsInputs)) {
      const output = document.getElementById(`${id}-value`);
      const setLabel = () => { output.value = `${Math.round(Number(input.value) * 100)}%`; };
      input.value = settings[id];
      setLabel();
      input.addEventListener('input', () => {
        setLabel();
        updateSettings(id, Number(input.value));
      });
    }
    document.querySelector('#settings-back').addEventListener('click', () => {
      this.show(this.previous, '', this.hasRun);
      this.buttons.settings.focus();
    });
  }

  openSettings(state) {
    this.previous = state;
    this.show('settings', '', this.hasRun);
    this.settingsInputs.volume.focus();
  }

  show(state, message = '', hasRun = false) {
    const content = {
      menu: ['Voxel Dungeon', 'Find your way through the torchlit ruins.', ['start', 'continue', 'settings']],
      paused: ['Paused', 'Your descent can wait.', ['resume', 'restart', 'settings', 'home']],
      victory: ['You escaped', message, ['start', 'home']],
      settings: ['Settings', '', []],
      defeated: ['You fell', message, ['restart', 'home']],
    }[state];
    this.hasRun = hasRun;
    this.buttons.continue.disabled = !hasRun;
    this.root.hidden = state === 'playing' || state === 'inventory';
    this.panel.hidden = state !== 'settings';
    this.error.textContent = '';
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
