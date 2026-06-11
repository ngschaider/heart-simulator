# Build-Time Voxelisation to Precomputed Binary

The current pipeline voxelises `heart.glb` at browser startup — a single closed mesh, ~14K triangles, fast enough to be imperceptible. The new pipeline must voxelise nine anatomical surfaces separately (four chamber walls, four cavity regions via erosion, IVS), apply per-chamber morphological erosion on a 128³ grid, and produce a 9-label volume. Running this in the browser on every load would add seconds of blocking JS work.

The voxelisation runs in a Node.js build script and writes the resulting 128³ label grid to `public/heart-volume.bin` (~2 MB raw). At runtime the app fetches this binary and uploads it directly to the GPU; no voxelisation executes in the browser. Erosion depth and voxel resolution are parameters in the build script, tuneable by re-running it without code changes.

The runtime call to `voxelizeGeometry()` in the heart view is superseded for the simulation mask upload.
