# Voxel Dungeon

A first-person, three-depth dungeon crawler built with Three.js, vanilla JavaScript, and Vite. Find an iron key on each depth, unlock the gate, and enter the portal. Look for loose stones and treasure chests, and avoid or disarm spikes. Stone sentinels patrol the dungeon and chase explorers they can see.

## Launch

Requires Node.js 20.19+ or 22.12+ and a desktop browser with WebGL 2 and pointer lock.

```sh
# From the Maze-Hunter repository root
npm install
npm run dev
```

Open the URL Vite prints, normally `http://localhost:5173/`. Select **New Game** to capture the mouse. **Continue** restores the current run on the same browser and origin. Checkpoints preserve the map, player position, health, inventory, and object states. Sentinels start their patrols again when a run is restored.

## Controls

| Input | Action |
| --- | --- |
| W, A, S, D | Move |
| Mouse | Look |
| Shift | Sprint |
| Space | Jump |
| E | Interact with the highlighted object |
| Escape | Pause and release the mouse |

Adjust volume and mouse sensitivity under **Settings**. Progress and settings are saved in LocalStorage.

## Production

```sh
npm run build
npm run preview
```

Run these commands from the repository root. Deploy the contents of `voxel-dungeon/dist/` to a static host. The game uses generated textures and Web Audio effects. The build includes all runtime files.
