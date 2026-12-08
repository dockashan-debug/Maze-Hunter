# Voxel Dungeon

A first-person, three-depth dungeon crawler built with Three.js, vanilla JavaScript, and Vite. Find an iron key on each depth, unlock the gate, and enter the portal. Look for loose stones and treasure chests, and avoid or disarm spikes. Stone sentinels patrol the dungeon and chase explorers they can see.

## Launch

Requires Node.js 20.19+ or 22.12+ and a desktop browser with WebGL 2 and pointer lock.

```sh
# From the Maze-Hunter repository root
npm install
npm run dev
```

Open the URL Vite prints, normally `http://localhost:5173/`. Select **New Game** to capture the mouse. **Continue** restores the current run on the same browser and origin. Checkpoints preserve the map, position, health, gear, hotbar, chest states, uncollected drops, and defeated sentinels. Surviving sentinels restart their patrols when you continue.

## Controls

| Input | Action |
| --- | --- |
| W, A, S, D | Move |
| Mouse | Look |
| Shift | Sprint |
| Space | Jump |
| Left click | Attack with the current weapon or fists |
| E | Interact with the highlighted object, or open and close inventory |
| I | Open or close inventory |
| 1–9 / mouse wheel | Select hotbar slot |
| F | Use the potion in the selected slot |
| Escape | Pause and release the mouse |

Chest contents spill onto the ground. Walk near coins, keys, potions, and equipment to collect them. If your pack is full, items stay on the floor. Items you drop can be picked up after you step away and return.

Drag items between slots, or select an item and choose **Move** or **Split**, then choose a destination. **Equip** moves an item to its matching equipment slot. A hotbar weapon takes priority over your main weapon. Use potions from either the hotbar or the inventory.

Adjust volume and mouse sensitivity under **Settings**. Progress and settings are saved in LocalStorage.

## Production

```sh
npm run build
npm run preview
```

Run these commands from the repository root. Deploy the contents of `voxel-dungeon/dist/` to a static host. The game uses generated textures and Web Audio effects. The build includes all runtime files.
