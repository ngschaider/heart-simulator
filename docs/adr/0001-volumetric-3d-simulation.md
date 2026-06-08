# ADR 001: Volumetric 3D Simulation

## Status
Accepted

## Context
The simulator needs to visualize electrical wave propagation inside a human heart. We considered three approaches:

1. **2D grid simulation** — Simulate on a flat 2D grid, optionally map to a 3D surface. Simplest but cannot show internal cardiac structure or transmural wave propagation.
2. **2D simulation + 3D surface mapping** — Run simulation on 2D grid, project onto 3D heart mesh via UV mapping. Moderate complexity, but the 2D→3D mapping is arbitrary and doesn't represent true internal anatomy.
3. **Volumetric 3D simulation** — Run simulation on a 3D voxel grid derived from the heart geometry. Most complex but enables arbitrary internal slicing and physiologically accurate ECG computation.

## Decision
We chose **volumetric 3D simulation** (option 3). The simulation runs on a 128×128×128 voxel grid (~2M cells) on the GPU via WebGL 2.0 shaders using the Aliev-Panfilov excitable media model. The 3D volume is the single source of truth for all visualizations and ECG computation.

## Consequences
- **Positive:** Learners can slice through the heart at any angle and see internal electrical activity. ECG is computed from the full 3D volume, capturing regional effects accurately. Arrhythmias (re-entry, scroll waves) are physiologically realistic in 3D.
- **Negative:** Higher computational cost than 2D. Requires 3D texture support in WebGL 2.0 (widely available). Slicing plane extraction adds rendering complexity.
- **Risk:** Performance on lower-end GPUs at 128³ resolution. Mitigated by making resolution configurable.
