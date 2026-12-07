export class Inventory {
  constructor(coins = 0, keys = 0) {
    this.coins = coins;
    this.keys = keys;
  }

  useKey() {
    if (!this.keys) return false;
    this.keys -= 1;
    return true;
  }
}
