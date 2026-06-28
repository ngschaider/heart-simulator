# ADR 005: Three.js Clipping Planes for Heart Dissection Mode

## Status
Accepted

## Context
The Heart Dissection Mode requires removing geometry on one side of the slicing plane so the learner can look into the heart. Two approaches were considered:

1. **Three.js `material.clippingPlanes`** — Apply a `THREE.Plane` to each heart mesh material. Requires `renderer.localClippingEnabled = true` globally. Three.js clips fragments in the rasterizer before the fragment shader runs.
2. **Shader-based `discard`** — Inject a `discard` statement into each mesh material's fragment shader (via `onBeforeCompile`) for fragments on the wrong side of the plane.

## Decision
We use **Three.js `material.clippingPlanes`** (option 1). It is the canonical Three.js mechanism for this use case, requires no changes to the existing vertex color shader pipeline, and is applied per-material with a single `THREE.Plane` object updated each frame.

`renderer.localClippingEnabled = true` is set once on the R3F `<Canvas>` via `onCreated`. Local clipping (per-material) is used rather than global clipping (`renderer.clippingPlanes`) to avoid affecting unrelated scene objects (e.g., the slice plane quad itself).

## Consequences
- **Positive:** No shader modifications; works with the existing `MeshStandardMaterial` vertex-color pipeline. Plane updates are cheap (one `THREE.Plane` object mutated per frame).
- **Negative:** `localClippingEnabled = true` has a small global performance cost (forces an extra GPU state check per draw call). Must iterate all heart mesh materials when the plane changes.
- **Not chosen:** Shader `discard` via `onBeforeCompile` would require patching Three.js shader internals and re-compiling materials when the cut mode changes — brittle and harder to maintain.
