import { equipmentSlots, items, validStack } from './Items.js';

export const hotbarSize = 9;
export const slotCount = 36;

export class Inventory {
  constructor(coins = 0, keys = 0, saved) {
    this.coins = coins;
    this.keys = keys;
    this.slots = Array.from({ length: slotCount }, (_, index) => {
      const stack = saved?.slots?.[index];
      return validStack(stack) && stack.id !== 'coin' ? structuredClone(stack) : null;
    });
    this.gear = Object.fromEntries(equipmentSlots.map(slot => {
      const stack = saved?.gear?.[slot];
      return [slot, validStack(stack) && items[stack.id].slot === slot ? structuredClone(stack) : null];
    }));
    this.select(Number.isInteger(saved?.selected) ? saved.selected : 0);
  }

  select(index) {
    this.selected = ((index % hotbarSize) + hotbarSize) % hotbarSize;
  }

  get active() {
    return this.slots[this.selected];
  }

  potionSlot() {
    if (items[this.active?.id]?.heal) return this.selected;
    return this.slots.findIndex(stack => items[stack?.id]?.heal);
  }

  get weapon() {
    return items[this.active?.id]?.swing ? this.active.id : this.gear.weapon?.id ?? 'fists';
  }

  get armor() {
    return Object.values(this.gear).reduce((total, stack) => total + (items[stack?.id]?.armor ?? 0), 0);
  }

  get bonus() {
    return items[this.gear.accessory?.id]?.bonus ?? 0;
  }

  useKey() {
    if (!this.keys) return false;
    this.keys -= 1;
    return true;
  }

  add(id, quantity) {
    if (id === 'coin') {
      this.coins += quantity;
      return quantity;
    }

    const { stack: limit } = items[id];
    let left = quantity;
    for (const stack of this.slots) {
      if (!left) break;
      if (stack?.id !== id || stack.quantity === limit) continue;
      const count = Math.min(left, limit - stack.quantity);
      stack.quantity += count;
      left -= count;
    }
    for (let index = 0; left && index < slotCount; index++) {
      if (this.slots[index]) continue;
      const count = Math.min(left, limit);
      this.slots[index] = { id, quantity: count };
      left -= count;
    }
    return quantity - left;
  }

  get(slot) {
    return Number.isInteger(slot) ? this.slots[slot] : this.gear[slot];
  }

  set(slot, stack) {
    if (Number.isInteger(slot)) this.slots[slot] = stack;
    else this.gear[slot] = stack;
  }

  accepts(slot, stack) {
    if (Number.isInteger(slot)) return slot >= 0 && slot < slotCount;
    return equipmentSlots.includes(slot) && (!stack || items[stack.id].slot === slot);
  }

  remove(slot, quantity) {
    const stack = this.get(slot);
    if (!stack || !Number.isInteger(quantity) || quantity < 1 || quantity > stack.quantity) return null;
    stack.quantity -= quantity;
    if (!stack.quantity) this.set(slot, null);
    return { id: stack.id, quantity };
  }

  move(from, to, split = false) {
    const source = this.get(from);
    const target = this.get(to);
    if (from === to || !source || !this.accepts(to, source)) return false;
    const quantity = split ? Math.ceil(source.quantity / 2) : source.quantity;
    if (!target) {
      this.set(to, this.remove(from, quantity));
      return true;
    }
    if (source.id === target.id && items[source.id].stack > 1) {
      const amount = Math.min(quantity, items[source.id].stack - target.quantity);
      if (!amount) return false;
      this.remove(from, amount);
      target.quantity += amount;
      return true;
    }
    if (split || !this.accepts(from, target)) return false;
    this.set(to, source);
    this.set(from, target);
    return true;
  }

  toggleEquip(from) {
    const item = items[this.get(from)?.id];
    if (!item?.slot) return false;
    if (typeof from === 'string') {
      const free = this.slots.findIndex(stack => !stack);
      return free >= 0 && this.move(from, free);
    }
    return this.move(from, item.slot);
  }

  salvage(slot) {
    const stack = this.get(slot);
    const quantity = items[stack?.id]?.armor ?? 0;
    if (!quantity) return 0;

    // Salvaging carried armor frees its slot. Equipped armor needs room in the pack.
    const limit = items.ironScrap.stack;
    const room = this.slots.reduce((total, current, index) => {
      if (!current || index === slot && stack.quantity === 1) return total + limit;
      return total + (current.id === 'ironScrap' ? limit - current.quantity : 0);
    }, 0);
    if (room < quantity) return 0;
    this.remove(slot, 1);
    return this.add('ironScrap', quantity);
  }

  snapshot() {
    const bag = structuredClone({ slots: this.slots, gear: this.gear, selected: this.selected });
    return { coins: this.coins, keys: this.keys, bag };
  }
}
