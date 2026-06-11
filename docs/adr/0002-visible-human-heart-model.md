# Visible Human Male Heart Model as Single Source of Truth

We needed a heart model that exposes internal chamber structure — distinguishable myocardial walls and hollow cavities — for both the 3D view and the simulation domain. Procedurally generating internal chamber surfaces (extending `generate-heart-mesh.mjs`) was considered but rejected: the outer shell was already hard to parameterise, and the interventricular septum, crescent-shaped RV, and four-chamber relative geometry would have been significantly harder with no guarantee of anatomical accuracy.

We use the Visible Human Male heart (`public/VH_M_Heart.glb`) as the single source of truth for both rendering and voxelisation. It provides 14 anatomically accurate named sub-meshes (four chambers, IVS, four valves, five papillary muscles) under a permissive licence. The procedural `scripts/generate-heart-mesh.mjs` and `public/heart.glb` are superseded.

## Constraint

The model provides only epicardial (outer) chamber surfaces — no explicit endocardial surfaces are included. Chamber cavities must therefore be derived at build time (see ADR 003).
