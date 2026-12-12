import assert from 'node:assert/strict';
import test from 'node:test';
import { HUD } from '../src/ui/HUD.js';

function makeHUD(t) {
  const elements = new Map();
  const element = () => ({
    hidden: true, value: 0, max: 1, dataset: {}, textContent: '', children: [],
    append(row) {
      this.children.push(row);
      row.remove = () => this.children.splice(this.children.indexOf(row), 1);
    },
    replaceChildren() { this.children = []; },
  });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      },
      createElement: element,
    },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'document', descriptor);
    else delete globalThis.document;
  });
  const hud = new HUD();
  hud.prompt.lastElementChild = element();
  return hud;
}

test('HUD shows real guardian health during an encounter and hides it afterward', t => {
  const hud = makeHUD(t);
  const state = { health: 35, level: 3, levels: 3, notices: [], guardianHealth: 40, guardianMaxHealth: 65 };
  hud.update(state);
  assert.equal(hud.guardian.hidden, false);
  assert.equal(hud.guardianHealth.value, 40);
  assert.equal(hud.guardianHealth.max, 65);
  assert.equal(hud.guardianValue.textContent, 40);
  assert.equal(hud.level.textContent, 'Depth 3 / 3');
  hud.update({ ...state, guardianHealth: 0 });
  assert.equal(hud.guardian.hidden, true);
});

test('HUD keeps persistent errors separate and reuses live notice rows for unchanged text', t => {
  const hud = makeHUD(t);
  const warning = { kind: 'warning', text: 'The ceiling is cracking.' };
  const reward = { kind: 'success', text: 'Gate unlocked' };
  const state = { health: 100, level: 2, levels: 3, notices: [warning, reward], error: 'Checkpoint could not be saved.' };
  hud.update(state);
  const [warningRow, rewardRow] = hud.notices.children;
  assert.equal(warningRow.dataset.kind, 'warning');
  assert.equal(rewardRow.dataset.kind, 'success');
  assert.equal(hud.error.hidden, false);
  assert.equal(hud.error.textContent, state.error);
  hud.update({ ...state, notices: [{ ...warning }, reward] });
  assert.equal(hud.notices.children[0], warningRow);
  assert.equal(hud.notices.children[1], rewardRow);
  hud.update({ ...state, notices: [reward], error: '' });
  assert.deepEqual(hud.notices.children, [rewardRow]);
  assert.equal(hud.error.hidden, true);
  hud.clearNotices();
  assert.deepEqual(hud.notices.children, []);
  assert.equal(hud.noticeRows.size, 0);
});
