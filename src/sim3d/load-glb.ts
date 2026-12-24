/**
 * Reading a GLB into a swimmable fish - spec 070 (FR-X02). Browser only.
 *
 * Bakes every mesh's world transform, merges them, keeps the base-colour
 * texture, and hands the result to `normaliseFish`.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { normaliseFish } from './glb-fish';
import type { FishGeometry } from './fish-mesh';

export interface GlbFish {
  geometry: FishGeometry;
  texture: HTMLCanvasElement | HTMLImageElement | ImageBitmap;
  headConfident: boolean;
}

export async function loadGlbFish(data: ArrayBuffer, options: { flip?: boolean } = {}): Promise<GlbFish> {
  const gltf = await new GLTFLoader().parseAsync(data, '');
  gltf.scene.updateMatrixWorld(true);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let image: GlbFish['texture'] | undefined;
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry;
    const p = g.attributes.position as THREE.BufferAttribute | undefined;
    if (!p) return;
    const t = g.attributes.uv as THREE.BufferAttribute | undefined;
    const offset = pos.length / 3;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
      pos.push(v.x, v.y, v.z);
      uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(offset + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(offset + i);
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
    if (!image && mat?.map?.image) image = mat.map.image as GlbFish['texture'];
  });
  if (!pos.length) throw new Error('The model file has no mesh in it.');
  const fish = normaliseFish({ positions: new Float32Array(pos), uvs: new Float32Array(uv), indices: new Uint32Array(idx) }, options);
  if (!image) {
    // No texture: a plain neutral grey, so the fish still shows.
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgb(150,150,150)';
    ctx.fillRect(0, 0, 4, 4);
    image = c;
  }
  const { headConfident, ...geometry } = fish;
  return { geometry, texture: image, headConfident };
}
