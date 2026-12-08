import { hotbarSize, slotCount } from '../gameplay/Inventory.js';
import { equipmentSlots, items, rarityColors } from '../gameplay/Items.js';
import { iconFor } from './ItemIcons.js';

const labels = { helmet: 'Helmet', chest: 'Chest armor', legs: 'Leg armor', boots: 'Boots', weapon: 'Main weapon', accessory: 'Accessory' };
const slots = Array.from({ length: slotCount }, (_, index) => index);
const slotFrom = button => /^\d+$/.test(button.dataset.slot) ? Number(button.dataset.slot) : button.dataset.slot;

export class InventoryView {
  root = document.querySelector('#inventory');
  playBar = document.querySelector('#hotbar');
  details = document.querySelector('#item-details');
  status = document.querySelector('#inventory-status');
  closeButton = document.querySelector('#inventory-close');
  actionButtons = Object.fromEntries(['use', 'equip', 'drop', 'split', 'move'].map(action => [
    action, document.querySelector(`#item-${action}`),
  ]));

  constructor(actions) {
    this.actions = actions;
    this.hudButtons = this.build(this.playBar, slots.slice(0, hotbarSize), true);
    this.buttons = [
      ...this.build(document.querySelector('#equipment-grid'), equipmentSlots),
      ...this.build(document.querySelector('#pack-grid'), slots.slice(hotbarSize)),
      ...this.build(document.querySelector('#inventory-hotbar'), slots.slice(0, hotbarSize)),
    ];
    this.closeButton.addEventListener('click', actions.close);
    for (const [action, button] of Object.entries(this.actionButtons)) {
      button.addEventListener('click', () => this.doAction(action));
    }
    this.root.addEventListener('click', event => {
      const button = event.target.closest('[data-slot]');
      if (!button) return;
      const slot = slotFrom(button);
      if (this.moveMode && this.selection !== slot && this.inventory.get(this.selection)) {
        if (this.actions.move(this.selection, slot, this.moveMode === 'split')) this.select(slot);
        else this.setStatus('This slot cannot accept that item.');
      } else this.select(slot);
      this.render();
    });
    this.root.addEventListener('contextmenu', event => {
      const button = event.target.closest('[data-slot]');
      if (!button) return;
      event.preventDefault();
      this.select(slotFrom(button));
      this.doAction('split');
    });
    this.root.addEventListener('dragstart', event => {
      const button = event.target.closest('[data-slot]');
      if (!button || !this.inventory.get(slotFrom(button))) {
        event.preventDefault();
        return;
      }
      this.dragged = slotFrom(button);
      this.select(this.dragged);
      event.dataTransfer.setData('text/plain', button.getAttribute('aria-label'));
      event.dataTransfer.effectAllowed = 'move';
    });
    this.root.addEventListener('dragover', event => {
      if (this.dragged !== undefined && event.target.closest('[data-slot]')) event.preventDefault();
    });
    this.root.addEventListener('drop', event => {
      const target = event.target.closest('[data-slot]');
      if (!target || this.dragged === undefined) return;
      event.preventDefault();
      const to = slotFrom(target);
      if (this.actions.move(this.dragged, to, false)) this.select(to);
      else this.setStatus('This slot cannot accept that item.');
      this.dragged = undefined;
      this.render();
    });
    this.root.addEventListener('dragend', () => { this.dragged = undefined; });
    this.root.addEventListener('pointerover', event => {
      const button = event.target.closest('[data-slot]');
      if (button) this.describe(slotFrom(button));
    });
    this.root.addEventListener('pointerout', event => {
      if (!event.relatedTarget?.closest?.('[data-slot]')) this.describe(this.selection);
    });
    this.root.addEventListener('focusin', event => {
      const button = event.target.closest('[data-slot]');
      if (button) this.describe(slotFrom(button));
    });
  }

  build(root, addresses, readOnly = false) {
    return addresses.map(slot => {
      const button = document.createElement(readOnly ? 'div' : 'button');
      if (!readOnly) button.type = 'button';
      button.className = 'item-slot';
      button.dataset.slot = slot;
      const hint = document.createElement('span');
      hint.className = 'slot-hint';
      hint.textContent = typeof slot === 'string' ? labels[slot] : slot < hotbarSize ? slot + 1 : '';
      const icon = document.createElement('img');
      icon.alt = '';
      icon.draggable = false;
      icon.hidden = true;
      const quantity = document.createElement('span');
      quantity.className = 'slot-quantity';
      button.append(hint, icon, quantity);
      root.append(button);
      return button;
    });
  }

  show(visible, inventory) {
    this.root.inert = !visible;
    this.root.setAttribute('aria-hidden', String(!visible));
    this.root.dataset.open = String(visible);
    this.inventory = inventory;
    if (visible) {
      this.select(inventory.selected);
      this.render();
      this.closeButton.focus({ preventScroll: true });
    }
    this.updateHotbar(inventory);
  }

  select(slot) {
    this.selection = slot;
    this.moveMode = null;
    this.setStatus('');
  }

  setStatus(text) {
    this.status.textContent = text;
  }

  doAction(action) {
    const stack = this.inventory.get(this.selection);
    if (!stack) return;
    if (action === 'split' || action === 'move') {
      if (action === 'split' && stack.quantity < 2) {
        this.render();
        return;
      }
      this.moveMode = action;
      this.setStatus(action === 'split' ? `Select a destination for ${Math.ceil(stack.quantity / 2)} items.`
        : 'Select a destination slot.');
    } else {
      const result = this.actions[action](this.selection, action === 'drop' && this.moveMode === 'split');
      if (result) this.moveMode = null;
      this.setStatus(result ? '' : action === 'use' ? 'Health is already full.' : 'No compatible free slot or drop location.');
    }
    this.render();
  }

  updateHotbar(inventory) {
    this.inventory = inventory;
    for (const button of this.hudButtons) this.paint(button, true);
    const held = document.querySelector('#held-item');
    const name = items[inventory.weapon].name;
    if (held.textContent !== name) held.textContent = name;
  }

  render() {
    for (const button of this.buttons) this.paint(button);
    this.updateHotbar(this.inventory);
    document.querySelector('#inventory-coins').textContent = this.inventory.coins;
    document.querySelector('#armor-rating').textContent = this.inventory.armor;
    const preview = document.querySelector('#character-preview');
    for (const [slot, stack] of Object.entries(this.inventory.gear)) {
      preview.dataset[slot] = String(Boolean(stack));
    }
    const stack = this.inventory.get(this.selection);
    const item = items[stack?.id];
    this.actionButtons.use.disabled = !item?.heal;
    this.actionButtons.equip.disabled = !item?.slot;
    this.actionButtons.equip.textContent = typeof this.selection === 'string' ? 'Unequip' : 'Equip';
    this.actionButtons.drop.disabled = !stack;
    this.actionButtons.move.disabled = !stack;
    this.actionButtons.split.disabled = !stack || stack.quantity < 2;
    this.describe(this.selection);
  }

  paint(button, readOnly = false) {
    const slot = slotFrom(button);
    const stack = this.inventory.get(slot);
    const item = items[stack?.id];
    const active = slot === this.inventory.selected;
    const selected = !readOnly && slot === this.selection;
    const display = `${stack?.id}:${stack?.quantity}:${active}:${selected}`;
    if (button.dataset.display === display) return;
    button.dataset.display = display;
    button.classList.toggle('active', active);
    button.classList.toggle('selected', selected);
    button.style.setProperty('--item-rarity', item ? rarityColors[item.rarity] : '');
    if (!readOnly) {
      button.draggable = Boolean(stack);
      button.setAttribute('aria-pressed', String(selected));
    }
    const label = labels[slot] ?? (slot < hotbarSize ? `Hotbar ${slot + 1}` : `Pack ${slot - hotbarSize + 1}`);
    button.setAttribute('aria-label', `${label}: ${item ? `${item.name} ×${stack.quantity}` : 'Empty'}`);
    const icon = button.children[1];
    icon.hidden = !item;
    if (item) icon.src = iconFor(item.icon);
    button.children[2].textContent = stack?.quantity > 1 ? stack.quantity : '';
  }

  describe(slot) {
    const stack = this.inventory.get(slot);
    const item = items[stack?.id];
    const [title, rarity, description, stats] = this.details.children;
    title.textContent = item?.name ?? labels[slot] ?? 'Empty slot';
    rarity.textContent = item?.rarity ?? '';
    rarity.style.color = item ? rarityColors[item.rarity] : '';
    description.textContent = item?.description ?? '';
    stats.textContent = item ? [
      item.damage && `${item.damage} damage · ${item.range.toFixed(1)} m reach · ${item.cooldown.toFixed(2)} s recovery`,
      item.armor && `+${item.armor} armor`, item.heal && `+${item.heal} health`, item.bonus && `+${item.bonus} attack`,
    ].filter(Boolean).join(' · ') : '';
  }
}
