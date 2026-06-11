/**
 * Morphological erosion of a binary 3D volume using a cubic (box) structuring element.
 *
 * A voxel survives erosion only if all voxels within `depth` in each axis are also set.
 * Implemented as three separable 1D min-filter passes (X → Y → Z).
 *
 * volume[x + y*g + z*g²] = 1 means filled, 0 means empty.
 *
 * Returns a new Uint8Array; the input is not modified.
 */
export function erode3D(volume: Uint8Array, gridSize: number, depth: number): Uint8Array {
  if (depth <= 0) return new Uint8Array(volume);

  const g = gridSize;
  let buf = new Uint8Array(volume);

  // Erode along X
  {
    const next = new Uint8Array(g * g * g);
    for (let z = 0; z < g; z++) {
      for (let y = 0; y < g; y++) {
        for (let x = 0; x < g; x++) {
          let keep = 1;
          for (let d = -depth; d <= depth && keep; d++) {
            const nx = x + d;
            if (nx < 0 || nx >= g || !buf[nx + y * g + z * g * g]) keep = 0;
          }
          next[x + y * g + z * g * g] = keep;
        }
      }
    }
    buf = next;
  }

  // Erode along Y
  {
    const next = new Uint8Array(g * g * g);
    for (let z = 0; z < g; z++) {
      for (let y = 0; y < g; y++) {
        for (let x = 0; x < g; x++) {
          let keep = 1;
          for (let d = -depth; d <= depth && keep; d++) {
            const ny = y + d;
            if (ny < 0 || ny >= g || !buf[x + ny * g + z * g * g]) keep = 0;
          }
          next[x + y * g + z * g * g] = keep;
        }
      }
    }
    buf = next;
  }

  // Erode along Z
  {
    const next = new Uint8Array(g * g * g);
    for (let z = 0; z < g; z++) {
      for (let y = 0; y < g; y++) {
        for (let x = 0; x < g; x++) {
          let keep = 1;
          for (let d = -depth; d <= depth && keep; d++) {
            const nz = z + d;
            if (nz < 0 || nz >= g || !buf[x + y * g + nz * g * g]) keep = 0;
          }
          next[x + y * g + z * g * g] = keep;
        }
      }
    }
    buf = next;
  }

  return buf;
}
