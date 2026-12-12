import assert from 'node:assert/strict';
import test from 'node:test';
import { Inventory } from '../src/gameplay/Inventory.js';
import { InventoryView } from '../src/ui/InventoryView.js';

const noop = () => {};

function fixture(t) {
  // Supply the DOM methods the view uses. Native keyboard activation and modal
  // focus restoration are exercised separately in the browser.
  const elements = new Map();
  const doc = {
    querySelector: selector => elements.get(selector),
    createElement: tag => new Element(tag),
  };
  class Element {
    dataset = {};
    children = [];
    attributes = new Map();
    handlers = new Map();
    tabIndex = 0;
    classList = { toggle: noop };
    style = { setProperty: noop };

    constructor(tag) {
      this.tag = tag;
    }

    append(...children) {
      for (const child of children) child.parentElement = this;
      this.children.push(...children);
    }

    closest() {
      return this.dataset.slot !== undefined ? this : this.parentElement?.closest();
    }

    querySelectorAll(tag) {
      return this.children.flatMap(child => [
        ...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag),
      ]);
    }

    getClientRects() {
      for (let node = this; node; node = node.parentElement) {
        if (node.hidden) return [];
      }
      return [{}];
    }

    setAttribute(key, value) { this.attributes.set(key, value); }
    getAttribute(key) { return this.attributes.get(key); }
    addEventListener(type, handler) { this.handlers.set(type, handler); }
    getContext() { return { fillRect: noop }; }
    toDataURL() { return 'data:image/png;base64,'; }

    emit(type, options) {
      const event = Object.assign(new Event(type, { cancelable: true }), options);
      Object.defineProperty(event, 'target', { value: this });
      for (let node = this; node; node = node.parentElement) node.handlers.get(type)?.(event);
      return event;
    }

    click() {
      if (!this.disabled) this.emit('click');
    }

    focus() {
      doc.activeElement = this;
      this.emit('focusin');
    }

    showModal() {
      this.open = true;
      this.returnFocus = doc.activeElement;
    }

    close() {
      this.open = false;
      this.returnFocus?.focus();
    }
  }

  const install = (name, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  };
  install('document', doc);
  install('getComputedStyle', group => ({ getPropertyValue: () => group.columns }));

  const add = (name, tag = 'div', parent) => {
    const element = new Element(tag);
    elements.set(`#${name}`, element);
    parent?.append(element);
    return element;
  };
  const previous = add('dungeon', 'canvas');
  const root = add('inventory', 'dialog');
  const close = add('inventory-close', 'button', root);
  const inventoryTab = add('inventory-tab', 'button', root);
  const mapTab = add('map-tab', 'button', root);
  const panel = add('inventory-items', 'section', root);
  const mapPanel = add('dungeon-map', 'section', root);
  const gear = add('equipment-grid', 'div', panel);
  const pack = add('pack-grid', 'div', panel);
  const bar = add('inventory-hotbar', 'div', panel);
  const quickUse = add('quick-use', 'button', panel);
  add('quick-use-hint');
  gear.columns = 2;
  pack.columns = bar.columns = 9;
  const details = add('item-details', 'div', panel);
  const title = add('item-name', 'strong');
  details.append(new Element('span'), title, new Element('small'), new Element('p'), new Element('p'));
  const controls = Object.fromEntries(['use', 'equip', 'split', 'move', 'drop', 'salvage'].map(action => [
    action, add(`item-${action}`, 'button', panel),
  ]));
  for (const id of ['item-preview', 'item-availability', 'inventory-status', 'inventory-coins',
    'armor-rating', 'character-preview', 'held-item', 'hotbar']) add(id);
  const inventory = new Inventory();
  inventory.add('knife', 1);
  inventory.add('potion', 5);
  const calls = [];
  const track = (action, apply) => (...args) => {
    calls.push([action, ...args]);
    return apply(...args);
  };
  const closeInventory = () => view.show(false, inventory);
  const view = new InventoryView({
    close: closeInventory,
    escape: track('escape', closeInventory),
    equip: track('equip', slot => inventory.toggleEquip(slot)),
    use: track('use', slot => inventory.remove(slot, 1)),
    quickUse: track('quickUse', () => inventory.remove(inventory.potionSlot(), 1)),
    salvage: track('salvage', slot => inventory.salvage(slot)),
    move: track('move', (from, to, split) => inventory.move(from, to, split)),
    drop: track('drop', (slot, half) => inventory.remove(slot, half ? Math.ceil(inventory.get(slot).quantity / 2) : inventory.get(slot).quantity)),
    drawMap: track('map', noop),
  });
  const slot = address => view.buttons.find(button => button.dataset.slot === address);
  previous.focus();
  view.show(true, inventory);
  return { doc, view, inventory, root, close, previous, slot, title, controls, calls, elements, gear, pack, bar,
    inventoryTab, mapTab, panel, mapPanel, quickUse };
}

test('hover and focus leave the selected item and Equip target intact', t => {
  const { slot, title, controls, calls, inventory, elements } = fixture(t);
  slot(1).emit('pointerover', { pointerType: 'mouse' });
  slot(1).focus();
  assert.match(elements.get('#item-preview').textContent, /Preview · Health Potion/);
  assert.equal(title.textContent, 'Knife');
  assert.equal(slot(0).getAttribute('aria-pressed'), 'true');
  assert.equal(slot(1).getAttribute('aria-pressed'), 'false');
  slot(1).emit('pointerout');
  assert.equal(elements.get('#item-preview').textContent, '');
  assert.equal(title.textContent, 'Knife');
  controls.equip.click();
  assert.deepEqual(calls, [['equip', 0, false]]);
  assert.equal(inventory.get('weapon').id, 'knife');
});

test('click changes the details, available actions and Use target together', t => {
  const { slot, title, controls, calls, inventory, elements } = fixture(t);
  slot(1).click();
  assert.equal(title.textContent, 'Health Potion');
  assert.equal(slot(1).getAttribute('aria-pressed'), 'true');
  assert.match(slot(1).getAttribute('aria-label'), /Health Potion, quantity 5/);
  assert.match(elements.get('#item-availability').textContent, /Equip requires gear/);
  slot(0).emit('pointerover');
  assert.equal(controls.equip.disabled, true);
  controls.use.click();
  assert.deepEqual(calls, [['use', 1, false]]);
  assert.equal(inventory.get(1).quantity, 4);
  assert.equal(inventory.get(0).id, 'knife');
});

test('Move, Split and Drop use the selected source even while another item is hovered', t => {
  const { slot, controls, calls, inventory, doc } = fixture(t);
  slot(1).click();
  slot(0).emit('pointerover');
  controls.split.click();
  assert.equal(doc.activeElement, slot(1));
  slot(9).click();
  controls.move.click();
  slot(10).click();
  controls.drop.click();
  assert.deepEqual(calls, [['move', 1, 9, true], ['move', 9, 10, false], ['drop', 10, false]]);
  assert.equal(inventory.get(1).quantity, 2);
  assert.equal(inventory.get(9), null);
  assert.equal(inventory.get(10), null);
});

test('empty slots disable actions and block callbacks and dragging', t => {
  const { slot, title, view, controls, calls, elements } = fixture(t);
  slot(2).click();
  assert.equal(title.textContent, 'Empty slot');
  assert.equal(elements.get('#item-availability').textContent, 'Select an item to enable actions.');
  assert(Object.values(controls).every(button => button.disabled));
  for (const action of Object.keys(controls)) view.doAction(action);
  slot(2).emit('contextmenu');
  assert(slot(2).emit('dragstart').defaultPrevented);
  assert.deepEqual(calls, []);
});

test('opening moves focus into the modal and Tab wraps among enabled controls', t => {
  const { root, doc, close, controls, gear, pack, bar } = fixture(t);
  assert.equal(root.open, true);
  assert.equal(doc.activeElement, close);
  for (const group of [gear, pack, bar]) {
    assert.equal(group.children.filter(button => button.tabIndex === 0).length, 1);
  }
  assert(close.emit('keydown', { key: 'Tab', shiftKey: true }).defaultPrevented);
  assert.equal(doc.activeElement, controls.drop);
  assert(controls.drop.emit('keydown', { key: 'Tab' }).defaultPrevented);
  assert.equal(doc.activeElement, close);
});

test('Close restores the previous control and Escape invokes the game handler once', t => {
  const { root, doc, view, inventory, close, previous, calls } = fixture(t);
  close.click();
  assert.equal(root.open, false);
  assert.equal(doc.activeElement, previous);
  view.show(true, inventory);
  assert(close.emit('keydown', { key: 'Escape', repeat: true }).defaultPrevented);
  assert.equal(root.open, true);
  assert(close.emit('keydown', { key: 'Escape' }).defaultPrevented);
  assert.deepEqual(calls, [['escape']]);
  assert.equal(root.open, false);
  assert.equal(doc.activeElement, previous);
});

test('arrows move the single Tab stop by visual row or column and may focus empty slots', t => {
  const { pack, slot, doc, title } = fixture(t);
  pack.columns = 6;
  slot(9).focus();
  assert(slot(9).emit('keydown', { key: 'ArrowRight' }).defaultPrevented);
  assert.equal(doc.activeElement, slot(10));
  slot(10).emit('keydown', { key: 'ArrowDown' });
  assert.equal(doc.activeElement, slot(16));
  slot(16).emit('keydown', { key: 'ArrowLeft' });
  assert.equal(doc.activeElement, slot(15));
  slot(15).emit('keydown', { key: 'ArrowUp' });
  assert.equal(doc.activeElement, slot(9));
  assert.equal(slot(9).tabIndex, 0);
  assert.equal(slot(10).tabIndex, -1);
  assert.equal(title.textContent, 'Knife');
  doc.activeElement.click();
  assert.equal(title.textContent, 'Empty slot');
});

test('drag uses its own source and dropping onto a matching stack still merges quantities', t => {
  const { slot, title, calls, inventory } = fixture(t);
  inventory.move(1, 2, true);
  const dataTransfer = { setData: noop };
  slot(2).emit('dragstart', { dataTransfer });
  assert.equal(dataTransfer.effectAllowed, 'move');
  assert.equal(title.textContent, 'Knife');
  assert(slot(1).emit('dragover').defaultPrevented);
  assert(slot(1).emit('drop').defaultPrevented);
  assert.deepEqual(calls, [['move', 2, 1, false]]);
  assert.deepEqual(inventory.get(1), { id: 'potion', quantity: 5 });
  assert.equal(inventory.get(2), null);
  assert.equal(title.textContent, 'Health Potion');
});

test('inspection leaves the equipped and active hotbar state intact', t => {
  const { view, slot, inventory, elements } = fixture(t);
  slot(1).click();
  assert.equal(inventory.selected, 0);
  assert.equal(inventory.weapon, 'knife');
  assert.equal(elements.get('#hotbar').children[0].dataset.display, 'knife:1:true:false');
  inventory.select(1);
  view.show(false, inventory);
  assert.equal(inventory.active.id, 'potion');
  assert.equal(elements.get('#hotbar').children[1].dataset.display, 'potion:5:true:false');
  view.show(true, inventory);
  assert.equal(slot(1).getAttribute('aria-pressed'), 'true');
});

test('quick use prefers the active potion but can reach the backpack without selecting it', t => {
  const { inventory, quickUse, view, title } = fixture(t);
  inventory.move(1, 15);
  view.render();
  quickUse.click();
  assert.equal(inventory.get(15).quantity, 4);
  assert.equal(inventory.selected, 0);
  assert.equal(title.textContent, 'Knife');
  inventory.set(0, { id: 'potion', quantity: 1 });
  quickUse.click();
  assert.equal(inventory.get(0), null);
  assert.equal(inventory.get(15).quantity, 4);
});

test('salvage requires confirmation and ignores double-clicks or a different selected stack', t => {
  const { inventory, view, slot, controls, calls } = fixture(t);
  inventory.add('helmet', 1);
  inventory.add('chestplate', 1);
  view.render();
  slot(2).click();
  controls.salvage.click();
  assert.equal(controls.salvage.textContent, 'Confirm salvage');
  controls.salvage.emit('click', { detail: 2 });
  assert.deepEqual(calls, []);
  assert.equal(inventory.get(2).id, 'helmet');
  slot(3).click();
  controls.salvage.click();
  assert.deepEqual(calls, []);
  controls.salvage.click();
  assert.deepEqual(calls, [['salvage', 3]]);
  assert.equal(inventory.get(2).id, 'helmet');
  assert.deepEqual(inventory.get(3), { id: 'ironScrap', quantity: 4 });
});

test('equipped armor is preserved if the pack cannot hold all the scraps', () => {
  const inventory = new Inventory();
  inventory.set('chest', { id: 'chestplate', quantity: 1 });
  for (let i = 0; i < inventory.slots.length; i++) inventory.set(i, { id: 'knife', quantity: 1 });
  inventory.set(0, { id: 'ironScrap', quantity: 30 });
  const before = inventory.snapshot();
  assert.equal(inventory.salvage('chest'), 0);
  assert.deepEqual(inventory.snapshot(), before);
  assert.equal(inventory.armor, 4);
  inventory.remove(1, 1);
  assert.equal(inventory.salvage('chest'), 4);
  assert.equal(inventory.get('chest'), null);
  assert.equal(inventory.armor, 0);
  assert.equal(inventory.get(0).quantity, 32);
  assert.equal(inventory.get(1).quantity, 2);
});

test('the map tab draws on selection and keeps Tab focus out of the hidden inventory panel', t => {
  const { doc, close, inventoryTab, mapTab, panel, mapPanel, calls } = fixture(t);
  inventoryTab.focus();
  inventoryTab.emit('keydown', { key: 'ArrowRight' });
  assert.equal(doc.activeElement, mapTab);
  assert.equal(mapTab.tabIndex, 0);
  assert.equal(inventoryTab.tabIndex, -1);
  assert.equal(mapPanel.hidden, false);
  assert.equal(panel.hidden, true);
  assert.deepEqual(calls, [['map']]);
  assert(mapTab.emit('keydown', { key: 'Tab' }).defaultPrevented);
  assert.equal(doc.activeElement, close);
});
