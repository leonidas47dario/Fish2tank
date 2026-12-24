/**
 * The tank around the fish (spec 071): sand, rocks, driftwood, plants, light
 * shafts, drifting particles, bubbles and the surface seen from below.
 *
 * Everything is generated here from seeded noise, so the scene ships no
 * textures or models of its own and is identical on every load.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from './behaviour';
import { LIGHT, PARTICLES, PLANT, RAYS, ROCK, SAND, SAND_LEVEL, SURFACE, TANK, WOOD } from './config';
import { GLOBAL, patch } from './patch';

// ── Noise ────────────────────────────────────────────────────────────────
function hash3(x: number, y: number, z: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  const L = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz);
  return L(
    L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  ) * 2 - 1;
}
export function fbm3(x: number, y: number, z: number, oct = 4) {
  let a = 0.5, f = 1, s = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise3(x * f, y * f, z * f); f *= 2.03; a *= 0.5; }
  return s;
}

const mix3 = (a: readonly number[], b: readonly number[], t: number): [number, number, number] =>
  [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];

/** A tiling grain texture and its normal map, drawn once on a canvas. */
function sandTextures(): { map: THREE.Texture; normal: THREE.Texture } {
  const N = 256;
  const h = new Float32Array(N * N);
  const cm = document.createElement('canvas'); cm.width = cm.height = N;
  const cn = document.createElement('canvas'); cn.width = cn.height = N;
  const im = cm.getContext('2d')!.createImageData(N, N);
  const inn = cn.getContext('2d')!.createImageData(N, N);
  const r = rng(11);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      // Tileable: sample noise on a torus.
      const a = (x / N) * Math.PI * 2, b = (y / N) * Math.PI * 2;
      const n = fbm3(Math.cos(a) * 3, Math.sin(a) * 3 + Math.cos(b) * 3, Math.sin(b) * 3, 4);
      const grain = r();
      h[y * N + x] = n * 0.6 + grain * 0.4;
      const c = mix3(SAND.dark, SAND.light, Math.min(1, Math.max(0, 0.55 + n * 0.6 + (grain - 0.5) * 0.35)));
      const k = (y * N + x) * 4;
      im.data[k] = c[0] * 255; im.data[k + 1] = c[1] * 255; im.data[k + 2] = c[2] * 255; im.data[k + 3] = 255;
    }
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const hx = h[y * N + ((x + 1) % N)]! - h[y * N + ((x + N - 1) % N)]!;
      const hy = h[((y + 1) % N) * N + x]! - h[((y + N - 1) % N) * N + x]!;
      const v = new THREE.Vector3(-hx * 2.2, -hy * 2.2, 1).normalize();
      const k = (y * N + x) * 4;
      inn.data[k] = (v.x * 0.5 + 0.5) * 255; inn.data[k + 1] = (v.y * 0.5 + 0.5) * 255;
      inn.data[k + 2] = (v.z * 0.5 + 0.5) * 255; inn.data[k + 3] = 255;
    }
  }
  cm.getContext('2d')!.putImageData(im, 0, 0);
  cn.getContext('2d')!.putImageData(inn, 0, 0);
  const map = new THREE.CanvasTexture(cm);
  map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(cn);
  for (const t of [map, normal]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 14); t.anisotropy = 4; }
  return { map, normal };
}

export function sandHeight(x: number, z: number) {
  const dunes = fbm3(x * 0.022, 0, z * 0.022, 3) * 2.2;
  const ripples = Math.sin(x * 0.9 + fbm3(x * 0.05, 1, z * 0.05, 2) * 6) * 0.12;
  // Rises gently toward the back, as aquascapes are built.
  const slope = ((-z + TANK.depth / 2) / TANK.depth) * 2.2;
  return SAND_LEVEL + dunes + ripples + slope;
}

function sand(shadows: boolean) {
  const W = TANK.length * 2.4, D = TANK.depth * 2.6;
  const g = new THREE.PlaneGeometry(W, D, 220, 160);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, sandHeight(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  const { map, normal } = sandTextures();
  const m = patch(new THREE.MeshStandardMaterial({
    map, normalMap: normal, normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.96, metalness: 0,
  }), { caustics: 1 });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = shadows;
  return mesh;
}

function rock(seed: number, radius: number) {
  // Merged first, so neighbouring faces share normals: a rock, not facets.
  const ico = new THREE.IcosahedronGeometry(radius, 5);
  ico.deleteAttribute('normal');
  ico.deleteAttribute('uv');
  const g = mergeVertices(ico);
  ico.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  const colors: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize();
    const d = fbm3(n.x * 1.6 + seed, n.y * 1.6, n.z * 1.6 - seed, 5);
    const strata = Math.sin(v.y * 1.8 + d * 3) * 0.04;
    v.addScaledVector(n, radius * (d * 0.38 + strata));
    v.y *= 0.62;
    p.setXYZ(i, v.x, v.y, v.z);
    const c = mix3(ROCK.dark, ROCK.light, Math.min(1, Math.max(0, 0.5 + d * 0.9 + n.y * 0.25)));
    colors.push(...c);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

function driftwood(r: () => number) {
  const pts = [];
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < 6; i++) {
    pts.push(new THREE.Vector3(x, y, z));
    x += 6 + r() * 5; y += (r() - 0.35) * 3.2; z += (r() - 0.5) * 4;
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(curve, 80, 1.3, 12, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  const colors: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const t = Math.floor(i / 13) / 80;
    const taper = 1.15 - t * 0.75;
    const pt = curve.getPointAt(Math.min(1, t));
    v.sub(pt).multiplyScalar(taper * (1 + fbm3(v.x * 0.8, v.y * 0.8, v.z * 0.8, 3) * 0.25)).add(pt);
    p.setXYZ(i, v.x, v.y, v.z);
    const bark = Math.abs(Math.sin(t * 160 + fbm3(v.x, v.y, v.z, 2) * 4));
    colors.push(...mix3(WOOD.dark, WOOD.light, 0.35 + bark * 0.5));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

/** Vallisneria-style ribbons, one instanced draw. */
function plants(r: () => number, shadows: boolean) {
  const blade = new THREE.PlaneGeometry(0.7, 1, 1, 14);
  blade.translate(0, 0.5, 0);
  const pos = blade.attributes.position as THREE.BufferAttribute;
  const bend: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i);
    // Ribbons taper to a soft point.
    pos.setX(i, pos.getX(i) * (1 - t * t * 0.7));
    bend.push(t);
    colors.push(...mix3(PLANT.base, PLANT.tip, t ** 0.8));
  }
  blade.setAttribute('aBend', new THREE.Float32BufferAttribute(bend, 1));
  blade.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  blade.computeVertexNormals();

  const clumps: Array<[number, number, number]> = [];
  for (let x = -TANK.length / 2 + 4; x < TANK.length / 2 - 4; x += 5 + r() * 6) {
    if (r() < 0.72) clumps.push([x, -TANK.depth / 2 + 3 + r() * 9, 1 + r() * 0.6]);
  }
  for (let i = 0; i < 5; i++) clumps.push([(r() - 0.5) * TANK.length * 0.9, (r() - 0.6) * TANK.depth * 0.6, 0.7 + r() * 0.4]);
  const perClump = 14;
  const mesh = new THREE.InstancedMesh(
    blade,
    patch(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62, metalness: 0 }), { sway: true, caustics: 0.6 }),
    clumps.length * perClump,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  let k = 0;
  for (const [cx, cz, scale] of clumps) {
    for (let i = 0; i < perClump; i++) {
      const x = cx + (r() - 0.5) * 3.5, z = cz + (r() - 0.5) * 3.5;
      const hgt = (TANK.height * (0.45 + r() * 0.5)) * scale;
      e.set((r() - 0.5) * 0.25, r() * Math.PI, (r() - 0.5) * 0.25);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, sandHeight(x, z) - 0.3, z), q, new THREE.Vector3(0.8 + r() * 0.6, Math.min(hgt, TANK.height - 1), 1));
      mesh.setMatrixAt(k++, m);
    }
  }
  mesh.count = k;
  mesh.castShadow = false;
  mesh.receiveShadow = shadows;
  return mesh;
}

function softDot(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function bubbleDot(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 18, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,0.05)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.92, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.arc(24, 22, 5, 0, Math.PI * 2); ctx.fill();
  return new THREE.CanvasTexture(c);
}

const RAY_VS = /* glsl */ `
varying vec2 vUv;
varying float vDepth;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const RAY_FS = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform vec3 uColor;
uniform float uStrength;
varying vec2 vUv;
varying float vDepth;
void main() {
  float across = sin( vUv.x * 3.14159 );
  float stripes = 0.55 + 0.45 * sin( vUv.x * 9.0 + uSeed + sin( uTime * 0.21 + uSeed ) * 2.0 ) * sin( vUv.x * 23.0 - uTime * 0.13 + uSeed );
  float down = smoothstep( 0.0, 0.35, vUv.y ) * pow( vUv.y, 0.6 ) * ( 1.0 - smoothstep( 0.8, 1.0, vUv.y ) );
  float soft = smoothstep( 0.0, 0.25, vUv.x ) * smoothstep( 1.0, 0.75, vUv.x );
  float flicker = 0.75 + 0.25 * sin( uTime * 0.5 + uSeed * 3.0 );
  float near = smoothstep( 4.0, 22.0, vDepth );
  gl_FragColor = vec4( uColor * uStrength * across * soft * stripes * down * flicker * near, 1.0 );
}`;

export interface Environment {
  group: THREE.Group;
  update(dt: number, camera: THREE.Camera): void;
  dispose(): void;
}

export function buildEnvironment(opts: { shadows: boolean }): Environment {
  const r = rng(2026);
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  const ground = sand(opts.shadows);
  group.add(ground);

  // Rocks: a few big ones toward the back, smaller ones scattered.
  const rockMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }), { caustics: 1 });
  const rockSpots: Array<[number, number, number]> = [
    [-30, -14, 6.5], [-21, -17, 4.2], [24, -15, 7.5], [34, -10, 4.5], [5, -19, 5], [-6, 8, 2.2], [16, 12, 1.8], [-38, 6, 2.6],
  ];
  rockSpots.forEach(([x, z, rad], i) => {
    const mesh = new THREE.Mesh(rock(i * 7.3, rad), rockMat);
    mesh.position.set(x, sandHeight(x, z) - rad * 0.12, z);
    mesh.rotation.y = r() * Math.PI * 2;
    mesh.castShadow = opts.shadows; mesh.receiveShadow = opts.shadows;
    group.add(mesh);
  });

  const woodMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }), { caustics: 1 });
  for (const [x, z, ry, rz] of [[-12, -6, 0.4, 0.25], [8, -12, 2.6, 0.18]] as const) {
    const mesh = new THREE.Mesh(driftwood(r), woodMat);
    mesh.position.set(x, sandHeight(x, z) + 0.4, z);
    mesh.rotation.set(0, ry, rz);
    mesh.castShadow = opts.shadows; mesh.receiveShadow = opts.shadows;
    group.add(mesh);
  }

  group.add(plants(r, opts.shadows));

  // Light shafts from the surface, slanting with the sun.
  const rays: THREE.Mesh[] = [];
  const sunDir = new THREE.Vector3(...LIGHT.sunFrom).normalize();
  for (let i = 0; i < 7; i++) {
    const w = 5 + r() * 9;
    const g = new THREE.PlaneGeometry(w, TANK.height * 2.2, 1, 1);
    g.translate(0, -TANK.height * 1.1, 0);
    const m = new THREE.ShaderMaterial({
      vertexShader: RAY_VS, fragmentShader: RAY_FS, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: {
        uTime: GLOBAL.uTime!, uSeed: { value: r() * 100 },
        uColor: { value: new THREE.Color(RAYS.color) }, uStrength: { value: RAYS.strength * (0.6 + r() * 0.8) },
      },
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set((r() - 0.5) * TANK.length * 1.1, TANK.height - 0.5, (r() - 0.5) * TANK.depth * 0.9);
    mesh.userData.tilt = new THREE.Vector3(-sunDir.x, 0, -sunDir.z).multiplyScalar(0.35);
    mesh.renderOrder = 5;
    rays.push(mesh);
    group.add(mesh);
  }

  // Suspended particles: what makes water read as a volume, not air.
  const pc = PARTICLES.count;
  const pp = new Float32Array(pc * 3);
  const seeds = new Float32Array(pc);
  for (let i = 0; i < pc; i++) {
    pp[i * 3] = (r() - 0.5) * TANK.length * 1.3;
    pp[i * 3 + 1] = SAND_LEVEL + r() * (TANK.height - SAND_LEVEL);
    pp[i * 3 + 2] = (r() - 0.5) * TANK.depth * 1.4;
    seeds[i] = r() * 100;
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const dot = softDot();
  const particles = new THREE.Points(pg, new THREE.PointsMaterial({
    map: dot, color: PARTICLES.color, size: 0.22, sizeAttenuation: true, transparent: true,
    opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  group.add(particles);

  // Bubbles from an air stone at the back left.
  const bc = 70;
  const bp = new Float32Array(bc * 3);
  const bs = new Float32Array(bc);
  const stone = new THREE.Vector3(-36, 0, -16);
  stone.y = sandHeight(stone.x, stone.z);
  for (let i = 0; i < bc; i++) { bs[i] = r(); bp[i * 3 + 1] = stone.y + r() * (TANK.height - stone.y); }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  const bubbleTex = bubbleDot();
  const bubbles = new THREE.Points(bg, new THREE.PointsMaterial({
    map: bubbleTex, size: 0.55, sizeAttenuation: true, transparent: true, depthWrite: false, opacity: 0.9,
  }));
  group.add(bubbles);
  const stoneMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 0.9, 16), new THREE.MeshStandardMaterial({ color: 0x3c3a36, roughness: 1 }));
  stoneMesh.position.copy(stone).add(new THREE.Vector3(0, 0.3, 0));
  group.add(stoneMesh);

  // The surface from below: Snell's window overhead, a mirror beyond it.
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(TANK.length * 3, TANK.depth * 3, 1, 1),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uTime: GLOBAL.uTime!, uSky: { value: new THREE.Color(SURFACE.sky) }, uMirror: { value: new THREE.Color(SURFACE.mirror) } },
      ]),
      vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4( position, 1.0 );
          vWorld = w.xyz;
          vec4 mvPosition = viewMatrix * w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <fog_pars_fragment>
        uniform float uTime;
        uniform vec3 uSky;
        uniform vec3 uMirror;
        varying vec3 vWorld;
        void main() {
          vec3 v = normalize( vWorld - cameraPosition );
          // Light from above enters within about 48.6 degrees of vertical.
          float window = smoothstep( 0.62, 0.72, v.y );
          float rip = sin( vWorld.x * 0.35 + uTime * 0.9 ) * sin( vWorld.z * 0.41 - uTime * 0.7 ) + sin( ( vWorld.x + vWorld.z ) * 0.9 + uTime * 1.6 ) * 0.4;
          vec3 col = mix( uMirror * ( 0.85 + 0.15 * rip ), uSky * ( 1.4 + 0.35 * rip ), window );
          gl_FragColor = vec4( col, 0.92 );
          #include <fog_fragment>
        }`,
    }),
  );
  surface.rotation.x = Math.PI / 2;
  surface.position.y = TANK.height;
  surface.renderOrder = 1;
  group.add(surface);

  disposables.push(dot, bubbleTex);

  const v = new THREE.Vector3();
  return {
    group,
    update(dt, camera) {
      const t = GLOBAL.uTime!.value as number;
      // Rays face the camera around their own vertical axis, keeping the slant.
      for (const ray of rays) {
        v.copy(camera.position).sub(ray.position);
        ray.rotation.set(0, Math.atan2(v.x, v.z), 0);
        ray.rotateOnWorldAxis(new THREE.Vector3(1, 0, 0), (ray.userData.tilt as THREE.Vector3).z);
        ray.rotateOnWorldAxis(new THREE.Vector3(0, 0, 1), -(ray.userData.tilt as THREE.Vector3).x);
      }
      const a = pg.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pc; i++) {
        const s = seeds[i]!;
        a.array[i * 3] = (a.array[i * 3] as number) + Math.sin(t * 0.13 + s) * 0.02 * dt * 10;
        a.array[i * 3 + 1] = (a.array[i * 3 + 1] as number) + (Math.sin(t * 0.1 + s * 2) * 0.012 - 0.004) * dt * 10;
        if ((a.array[i * 3 + 1] as number) < SAND_LEVEL) a.array[i * 3 + 1] = TANK.height - 0.5;
      }
      a.needsUpdate = true;
      const b = bg.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < bc; i++) {
        let y = (b.array[i * 3 + 1] as number) + (5 + bs[i]! * 4) * dt;
        if (y > TANK.height) y = stone.y + 0.5;
        const rise = y - stone.y;
        b.array[i * 3] = stone.x + Math.sin(rise * 0.7 + bs[i]! * 20) * (0.3 + rise * 0.03);
        b.array[i * 3 + 1] = y;
        b.array[i * 3 + 2] = stone.z + Math.cos(rise * 0.6 + bs[i]! * 13) * (0.3 + rise * 0.03);
      }
      b.needsUpdate = true;
    },
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose()); else mat?.dispose();
      });
      disposables.forEach((d) => d.dispose());
    },
  };
}
