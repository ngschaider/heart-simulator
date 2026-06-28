/** Canonical grid dimension constants for the 3D Volumetric Simulation.
 *
 * All files that need these values import from here. The build script
 * (scripts/build-heart-volume.mjs) keeps its own copy with a comment
 * pointing back to this file.
 */

export const GRID_RESOLUTION = 256;
export const ATLAS_TILES = 16;            // tiles per axis in the 2D atlas
export const PADDING = 16;               // voxel border on each side
export const ACTIVE_SIZE = GRID_RESOLUTION - 2 * PADDING; // 224
export const ATLAS_SIZE = GRID_RESOLUTION * ATLAS_TILES;  // 4096
