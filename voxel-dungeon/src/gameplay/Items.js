export const equipmentSlots = ['helmet', 'chest', 'legs', 'boots', 'weapon', 'accessory'];
export const rarityColors = { common: '#d9b99b', rare: '#79bfc8', epic: '#c395df', legendary: '#efbb64' };

export const items = {
  coin: { name: 'Gold coin', rarity: 'common', icon: 'coin', stack: 999, description: 'Currency recovered from the ruins.' },
  fists: { name: 'Fists', rarity: 'common', icon: 'fist', damage: 5, range: 1.5, cooldown: 0.34, swing: 'punch' },
  knife: { name: 'Knife', rarity: 'common', icon: 'knife', stack: 1, slot: 'weapon', damage: 12, range: 2, cooldown: 0.25, swing: 'stab',
    description: 'A quick blade for fighting at close quarters.' },
  sword: { name: 'Iron Sword', rarity: 'rare', icon: 'sword', stack: 1, slot: 'weapon', damage: 25, range: 3, cooldown: 0.55, swing: 'slash',
    description: 'A balanced blade with a long reach.' },
  greatsword: { name: 'Greatsword', rarity: 'legendary', icon: 'greatsword', stack: 1, slot: 'weapon', damage: 40, range: 3.5, cooldown: 0.86, swing: 'cleave',
    description: 'A heavy blade that strikes hard and recovers slowly.' },
  potion: { name: 'Health Potion', rarity: 'common', icon: 'potion', stack: 8, heal: 30, description: 'Restores up to 30 health.' },
  helmet: { name: 'Iron Helm', rarity: 'rare', icon: 'helmet', stack: 1, slot: 'helmet', armor: 2, description: 'A battered helm lined with leather.' },
  chestplate: { name: 'Sentinel Cuirass', rarity: 'epic', icon: 'chest', stack: 1, slot: 'chest', armor: 4, description: 'Salvaged armor from a sentinel.' },
  greaves: { name: 'Iron Greaves', rarity: 'rare', icon: 'legs', stack: 1, slot: 'legs', armor: 2, description: 'Jointed guards for both legs.' },
  boots: { name: 'Delver Boots', rarity: 'common', icon: 'boots', stack: 1, slot: 'boots', armor: 1, description: 'Heavy soles and leather ankle guards.' },
  charm: { name: 'Ember Charm', rarity: 'epic', icon: 'charm', stack: 1, slot: 'accessory', bonus: 3, description: 'Adds 3 damage to melee attacks.' },
  ironScrap: { name: 'Iron Scraps', rarity: 'common', icon: 'scrap', stack: 32, description: 'Metal recovered from salvaged armor.' },
};

export function validStack(value) {
  const item = value && Object.hasOwn(items, value.id) ? items[value.id] : null;
  return Boolean(item?.stack && Number.isInteger(value.quantity) && value.quantity > 0 && value.quantity <= item.stack);
}
