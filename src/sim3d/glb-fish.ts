/**
 * Any GLB to a swimmable fish - spec 070 (FR-X02).
 *
 * An image-to-3D model hands back a mesh in its own pose and scale. The tank
 * needs the same thing the on-device engine makes (`FishGeometry`): one fish
 * length long, centred, head at +X, back up +Y, and an `along` attribute
 * running 0 at the tail to 1 at the snout for the swimming body wave.
 *
 * PURE (works on flat arrays), so it is tested with a synthetic mesh. Reading
 * the GLB file itself is `loadGlbFish`, which needs three.js and a browser.
 */
import { columnHeights, headEvidence } from './silhouette';
import type { FishGeometry } from './fish-mesh';

export interface RawMesh {
  positions: Float32Array;
  uvs?: Float32Array;
  indices?: Uint32Array;
}

/**
 * Lay a mesh out as a fish. `up` says which source axis is up (models from
 * the image-to-3D services are Y-up). The long horizontal axis becomes +X;
 * which end is the head is read from a side-on silhouette with the same rule
 * the photo engine uses, and `flip` overrides it.
 */
export function normaliseFish(mesh: RawMesh, options: { flip?: boolean } = {}): FishGeometry & { headConfident: boolean } {
  const P = mesh.positions;
  const n = P.length / 3;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += P[i * 3]!; cz += P[i * 3 + 2]!; }
  cx /= n; cz /= n;
  // Principal horizontal axis (XZ plane).
  let sxx = 0, szz = 0, sxz = 0;
  for (let i = 0; i < n; i++) {
    const dx = P[i * 3]! - cx, dz = P[i * 3 + 2]! - cz;
    sxx += dx * dx; szz += dz * dz; sxz += dx * dz;
  }
  const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const c = Math.cos(theta), s = Math.sin(theta);

  const out = new Float32Array(P.length);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const dx = P[i * 3]! - cx, dz = P[i * 3 + 2]! - cz;
    const x = dx * c + dz * s, z = -dx * s + dz * c, y = P[i * 3 + 1]!;
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const length = Math.max(1e-9, maxX - minX);

  // Side-on silhouette (x, y), rasterised from the vertices, to find the head.
  const cols = 96;
  const rows = Math.max(12, Math.min(160, Math.ceil(((maxY - minY) / length) * cols))) + 2;
  const inside = new Uint8Array((cols + 2) * rows);
  for (let i = 0; i < n; i++) {
    const cI = 1 + Math.min(cols - 1, Math.floor(((out[i * 3]! - minX) / length) * cols));
    const rI = 1 + Math.min(rows - 3, Math.floor(((maxY - out[i * 3 + 1]!) / length) * cols));
    inside[rI * (cols + 2) + cI] = 1;
  }
  // Vertices sample the surface sparsely; fill each column top to bottom.
  const filled = inside.slice();
  for (let q = 1; q < cols + 1; q++) {
    let top = -1, bottom = -1;
    for (let r = 1; r < rows - 1; r++) if (inside[r * (cols + 2) + q]) { if (top < 0) top = r; bottom = r; }
    for (let r = top; r >= 0 && r <= bottom; r++) filled[r * (cols + 2) + q] = 1;
  }
  const heights = columnHeights(filled, cols + 2, rows);
  const evidence = headEvidence(filled, cols + 2, rows, heights);
  const headConfident = Math.abs(evidence) > 0.08;
  let headRight = evidence >= 0;
  if (options.flip) headRight = !headRight;

  const along = new Float32Array(n);
  const midY = (minY + maxY) / 2, midZ = (minZ + maxZ) / 2, midX = (minX + maxX) / 2;
  for (let i = 0; i < n; i++) {
    let x = (out[i * 3]! - midX) / length;
    let z = (out[i * 3 + 2]! - midZ) / length;
    if (!headRight) { x = -x; z = -z; } // a turn of 180 degrees about Y, not a mirror
    out[i * 3] = x; out[i * 3 + 1] = (out[i * 3 + 1]! - midY) / length; out[i * 3 + 2] = z;
    along[i] = x + 0.5;
  }

  let indices = mesh.indices;
  if (!indices) { indices = new Uint32Array(n); for (let i = 0; i < n; i++) indices[i] = i; }
  return {
    positions: out,
    uvs: mesh.uvs ?? new Float32Array(n * 2),
    along,
    indices,
    height: (maxY - minY) / length,
    thickness: (maxZ - minZ) / length,
    headConfident,
  };
}
