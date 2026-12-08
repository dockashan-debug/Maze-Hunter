const messages = {
  'graphics-init': 'The graphics renderer could not start. Check that WebGL 2 is available in this browser.',
  'graphics-lost': 'Graphics were interrupted. The dungeon is paused until graphics return.',
  'graphics-render': 'The dungeon could not be rendered. Try again when graphics are available.',
  'pointer-lock': 'The browser could not capture the mouse. Click to retry.',
  'pointer-interrupted': 'Mouse capture was interrupted. Click to try again.',
  generation: 'The dungeon could not be generated. Try again.',
  'level-init': 'The level could not be initialized. Try again.',
  'audio-init': 'Audio could not start. The game can continue without sound.',
  'audio-resume': 'Audio could not resume. The game can continue without sound.',
  startup: 'The game could not start. Reload the page to try again.',
  simulation: 'An unexpected error paused the game. Select Resume to retry.',
};

export class RuntimeFailure extends Error {
  constructor(code, cause) {
    super(messages[code], { cause });
    this.name = 'RuntimeFailure';
    this.code = code;
  }
}

export function runtimeMessage(error) {
  return error instanceof RuntimeFailure ? error.message : messages.startup;
}
