# Erosion-Derived Chamber Cavities

The 3D Heart Model (ADR 002) provides only the outer (epicardial) surface of each chamber. No endocardial surface meshes are included, so the blood-filled hollow interior of each chamber cannot be read directly from the geometry. The learner must be able to see cavities and hollow spaces when the slicing plane cuts through the heart — a uniform solid fill is not acceptable.

At build time, each chamber's voxel volume is morphologically eroded inward by an approximated wall thickness — roughly 8–12 voxels for the ventricles and 4–6 voxels for the atria at 128³ resolution. The eroded central region is labelled as the chamber's cavity; the outer ring retains the wall label. This gives a recognisable hollow cross-section without requiring endocardial surface data.

## Consequences

Wall thickness is uniform per chamber rather than anatomically varying; the apical and thin-walled regions may not erode correctly without shape-aware erosion. The erosion depth is a tunable build-time parameter. If anatomically accurate endocardial surfaces become available, the erosion step can be replaced by direct voxelisation of those surfaces without other pipeline changes.
