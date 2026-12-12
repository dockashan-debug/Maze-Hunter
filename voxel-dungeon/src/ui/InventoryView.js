import { hotbarSize, slotCount } from '../gameplay/Inventory.js';
import { equipmentSlots, items, rarityColors } from '../gameplay/Items.js';
import { iconFor } from './ItemIcons.js';

const labels = { helmet: 'Helmet', chest: 'Chest armor', legs: 'Leg armor', boots: 'Boots', weapon: 'Main weapon', accessory: 'Accessory' };
const slots = Array.from({ length: slotCount }, (_, index) => index);
const slotFrom = button => /^\d+$/.test(button.dataset.slot) ? Number(button.dataset.slot) : button.dataset.slot;
const arrows = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

function availableActions(stack) {
  const item = items[stack?.id];
  return {
    use: Boolean(item?.heal), equip: Boolean(item?.slot), split: stack?.quantity >= 2,
    move: Boolean(stack), drop: Boolean(stack), salvage: Boolean(item?.armor),
  };
}

export class InventoryView {
  root = document.querySelector('#inventory');
  playBar = document.querySelector('#hotbar');
  details = document.querySelector('#item-details');
  preview = document.querySelector('#item-preview');
  availability = document.querySelector('#item-availability');
  status = document.querySelector('#inventory-status');
  closeButton = document.querySelector('#inventory-close');
  heldItem = document.querySelector('#held-item');
  quickUse = document.querySelector('#quick-use');
  quickUseHint = document.querySelector('#quick-use-hint');
  tabs = { inventory: document.querySelector('#inventory-tab'), map: document.querySelector('#map-tab') };
  panels = { inventory: document.querySelector('#inventory-items'), map: document.querySelector('#dungeon-map') };
  actionButtons = Object.fromEntries(['use', 'equip', 'drop', 'split', 'move', 'salvage'].map(action => [
    action, document.querySelector(`#item-${action}`),
  ]));

  constructor(actions, signal) {
    const options = { signal };
    this.actions = actions;
    this.hudButtons = this.build(this.playBar, slots.slice(0, hotbarSize), true);
    this.buttons = [
      ...this.build(document.querySelector('#equipment-grid'), equipmentSlots),
      ...this.build(document.querySelector('#pack-grid'), slots.slice(hotbarSize)),
      ...this.build(document.querySelector('#inventory-hotbar'), slots.slice(0, hotbarSize)),
    ];
    this.closeButton.addEventListener('click', actions.close, options);
    this.quickUse.addEventListener('click', () => {
      this.salvageStack = null;
      this.moveMode = null;
      this.setStatus(this.actions.quickUse() ? 'Health restored.' : 'Health is already full.');
      this.render();
    }, options);
    for (const [tab, button] of Object.entries(this.tabs)) {
      button.addEventListener('click', () => this.showTab(tab), options);
    }
    for (const [action, button] of Object.entries(this.actionButtons)) {
      button.addEventListener('click', event => {
        if (action !== 'salvage' || !(event.detail > 1)) this.doAction(action);
      }, options);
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
    }, options);
    this.root.addEventListener('contextmenu', event => {
      const button = event.target.closest('[data-slot]');
      if (!button) return;
      event.preventDefault();
      this.select(slotFrom(button));
      if (availableActions(this.inventory.get(this.selection)).split) this.doAction('split');
      else this.render();
    }, options);
    this.root.addEventListener('dragstart', event => {
      const button = event.target.closest('[data-slot]');
      if (!button || !this.inventory.get(slotFrom(button))) {
        event.preventDefault();
        return;
      }
      this.dragged = slotFrom(button);
      event.dataTransfer.setData('text/plain', button.getAttribute('aria-label'));
      event.dataTransfer.effectAllowed = 'move';
    }, options);
    this.root.addEventListener('dragover', event => {
      if (this.dragged !== undefined && event.target.closest('[data-slot]')) event.preventDefault();
    }, options);
    this.root.addEventListener('drop', event => {
      const target = event.target.closest('[data-slot]');
      if (!target || this.dragged === undefined) return;
      event.preventDefault();
      const to = slotFrom(target);
      if (this.actions.move(this.dragged, to, false)) this.select(to);
      else this.setStatus('This slot cannot accept that item.');
      this.dragged = undefined;
      this.render();
    }, options);
    this.root.addEventListener('dragend', () => { this.dragged = undefined; }, options);
    this.root.addEventListener('pointerover', event => {
      if (event.pointerType === 'touch') return;
      const button = event.target.closest('[data-slot]');
      this.hovered = button ? slotFrom(button) : undefined;
      this.renderPreview();
    }, options);
    this.root.addEventListener('pointerout', event => {
      if (!event.relatedTarget?.closest?.('[data-slot]')) {
        this.hovered = undefined;
        this.renderPreview();
      }
    }, options);
    this.root.addEventListener('focusin', event => {
      const button = event.target.closest('[data-slot]');
      if (button) this.setTabStop(button);
    }, options);
    this.root.addEventListener('keydown', event => this.onKeyDown(event), options);
    this.root.addEventListener('cancel', event => {
      event.preventDefault();
      this.actions.escape();
    }, options);
  }

  dispose() {
    if (this.root.open) this.root.close();
    for (const button of [...this.buttons, ...this.hudButtons]) button.remove();
  }

  build(root, addresses, readOnly = false) {
    return addresses.map(slot => {
      const button = document.createElement(readOnly ? 'div' : 'button');
      if (!readOnly) {
        button.type = 'button';
        button.tabIndex = slot === addresses[0] ? 0 : -1;
      }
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

  show(visible, inventory, tab = 'inventory') {
    this.inventory = inventory;
    if (!visible && this.root.open) this.root.close();
    if (visible) {
      const opening = !this.root.open;
      if (opening) {
        this.hovered = undefined;
        this.dragged = undefined;
        this.select(inventory.selected);
        this.showTab(tab);
        this.root.showModal();
        this.closeButton.focus({ preventScroll: true });
      } else if (this.tab === 'inventory') this.render();
    } else {
      this.updateHotbar(inventory);
    }
  }

  showTab(tab, focus = false) {
    if (this.tab !== tab) {
      this.tab = tab;
      this.salvageStack = null;
      this.moveMode = null;
      this.setStatus('');
      for (const [name, button] of Object.entries(this.tabs)) {
        const active = name === tab;
        button.setAttribute('aria-selected', String(active));
        button.tabIndex = active ? 0 : -1;
        this.panels[name].hidden = !active;
      }
    }
    if (tab === 'map') this.actions.drawMap();
    else this.render();
    if (focus) this.tabs[tab].focus();
  }

  selectedButton() {
    return this.buttons.find(button => slotFrom(button) === this.selection);
  }

  setTabStop(button) {
    for (const sibling of button.parentElement.children) sibling.tabIndex = sibling === button ? 0 : -1;
  }

  onKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) this.actions.escape();
      return;
    }
    if (event.key === 'Tab') {
      const stops = [...this.root.querySelectorAll('button')]
        .filter(button => !button.disabled && button.tabIndex >= 0 && button.getClientRects().length);
      const boundary = event.shiftKey ? stops[0] : stops.at(-1);
      if (event.target === boundary) {
        event.preventDefault();
        (event.shiftKey ? stops.at(-1) : stops[0]).focus();
      }
      return;
    }
    if (event.target === this.actionButtons.salvage && event.repeat && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      return;
    }
    if (Object.values(this.tabs).includes(event.target) && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const tab = event.key === 'Home' || (event.key !== 'End' && this.tab === 'map') ? 'inventory' : 'map';
      this.showTab(tab, true);
      return;
    }
    const button = event.target.closest('[data-slot]');
    if (!button || !arrows.has(event.key)) return;
    event.preventDefault();
    const group = button.parentElement;
    const buttons = [...group.children];
    const columns = Number(getComputedStyle(group).getPropertyValue('--slot-columns')) || 1;
    const index = buttons.indexOf(button);
    const column = index % columns;
    switch (event.key) {
      case 'ArrowLeft': if (column > 0) buttons[index - 1].focus(); break;
      case 'ArrowRight': if (column < columns - 1) buttons[index + 1]?.focus(); break;
      case 'ArrowUp': buttons[index - columns]?.focus(); break;
      case 'ArrowDown':
        if (index - column + columns < buttons.length) buttons[Math.min(index + columns, buttons.length - 1)].focus();
        break;
    }
  }

  select(slot) {
    this.selection = slot;
    this.moveMode = null;
    this.salvageStack = null;
    this.setTabStop(this.selectedButton());
    this.setStatus('');
  }

  setStatus(text) {
    this.status.textContent = text;
  }

  doAction(action) {
    const stack = this.inventory.get(this.selection);
    if (!availableActions(stack)[action]) return;
    if (action !== 'salvage') this.salvageStack = null;
    if (action === 'salvage') {
      this.moveMode = null;
      if (this.salvageStack === stack) {
        const quantity = this.actions.salvage(this.selection);
        this.salvageStack = null;
        this.setStatus(quantity ? `Recovered Iron Scraps ×${quantity}.` : 'Make room for the scraps in your pack first.');
      } else {
        this.salvageStack = stack;
        const item = items[stack.id];
        this.setStatus(`Break down ${item.name} for Iron Scraps ×${item.armor}?`);
      }
    } else if (action === 'split' || action === 'move') {
      this.moveMode = action;
      this.setStatus(action === 'split' ? `Select a destination for ${Math.ceil(stack.quantity / 2)} items.`
        : 'Select a destination slot.');
      this.selectedButton().focus();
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
    const name = items[inventory.weapon].name;
    if (this.heldItem.textContent !== name) this.heldItem.textContent = name;
    const potionAvailable = inventory.potionSlot() >= 0;
    if (this.quickUseHint.hidden === potionAvailable) this.quickUseHint.hidden = !potionAvailable;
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
    const enabled = availableActions(this.inventory.get(this.selection));
    const focused = document.activeElement;
    this.quickUse.disabled = this.inventory.potionSlot() < 0;
    for (const [action, button] of Object.entries(this.actionButtons)) button.disabled = !enabled[action];
    if (focused?.disabled && (focused === this.quickUse || Object.values(this.actionButtons).includes(focused))) {
      this.selectedButton().focus();
    }
    this.actionButtons.salvage.textContent = this.salvageStack ? 'Confirm salvage' : 'Salvage';
    this.actionButtons.equip.textContent = typeof this.selection === 'string' ? 'Unequip' : 'Equip';
    this.availability.textContent = enabled.move ? [
      !enabled.use && 'Use requires a consumable.',
      !enabled.equip && 'Equip requires gear.',
      !enabled.split && 'Split requires at least two items.',
    ].filter(Boolean).join(' ') : 'Select an item to enable actions.';
    this.describeSelection();
    this.renderPreview();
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
    button.dataset.filled = String(Boolean(item));
    button.classList.toggle('active', active);
    button.classList.toggle('selected', selected);
    button.style.setProperty('--item-rarity', item ? rarityColors[item.rarity] : '');
    if (!readOnly) {
      button.draggable = Boolean(stack);
      button.setAttribute('aria-pressed', String(selected));
    }
    const label = labels[slot] ?? (slot < hotbarSize ? `Hotbar ${slot + 1}` : `Pack ${slot - hotbarSize + 1}`);
    button.setAttribute('aria-label', `${label}: ${item ? `${item.name}${stack.quantity > 1 ? `, quantity ${stack.quantity}` : ''}` : 'Empty'}`);
    const icon = button.children[1];
    icon.hidden = !item;
    if (item) icon.src = iconFor(item.icon);
    button.children[2].textContent = stack?.quantity > 1 ? stack.quantity : '';
  }

  describeSelection() {
    const stack = this.inventory.get(this.selection);
    const item = items[stack?.id];
    const [, title, rarity, description, stats, icon] = this.details.children;
    title.textContent = item?.name ?? 'Empty slot';
    rarity.textContent = item?.rarity ?? '';
    rarity.style.color = item ? rarityColors[item.rarity] : '';
    description.textContent = item?.description ?? '';
    stats.textContent = item ? [
      item.damage && `${item.damage} damage · ${item.range.toFixed(1)} m reach · ${item.cooldown.toFixed(2)} s recovery`,
      item.armor && `+${item.armor} armor`, item.heal && `+${item.heal} health`, item.bonus && `+${item.bonus} attack`,
    ].filter(Boolean).join(' · ') : '';
    if (icon) {
      icon.hidden = !item;
      if (item) icon.src = iconFor(item.icon);
    }
  }

  renderPreview() {
    const stack = this.hovered === this.selection ? null : this.inventory.get(this.hovered);
    const item = items[stack?.id];
    const description = item ? `Preview · ${item.name} · ${item.description}` : '';
    if (this.preview.textContent !== description) this.preview.textContent = description;
  }
}
