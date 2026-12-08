# Maze-Hunter

From the repository root, install dependencies and start Voxel Dungeon.

```sh
npm install
npm run dev
```

Once Vite reports it is ready, open `http://localhost:5173/`. Run `npm run build` from the repository root to generate `voxel-dungeon/dist/`.

See the [Voxel Dungeon README](voxel-dungeon/README.md) for controls and browser requirements.

## If port 5173 is already in use

Vite stops if another process is listening on port 5173. On Windows, use PowerShell to identify the listener:

```powershell
Get-NetTCPConnection -LocalPort 5173 -State Listen |
  ForEach-Object { Get-Process -Id $_.OwningProcess } |
  Select-Object Id, ProcessName, Path
```

Stop the old dev server in its terminal and run `npm run dev` again from Maze-Hunter. To keep both servers running, use `npm run dev -- --port 5174` and open the new URL printed by Vite.
