/**
 * The 3D tank - spec 069 (FR-X01).
 *
 * The only file in `src/sim3d/` that touches three.js or the DOM. It owns the
 * renderer, the tank set-dressing and the animation loop, and it reads fish
 * positions out of the pure behaviour model (`behavior.ts`) every frame.
 *
 * COLOURS. Scene colours are literals here on purpose: they are materials in a
 * 3D world (sand, glass, plant), not UI chrome, so the token contract in
 * `src/theme/tokens.css` does not reach them. Spec 069 says so.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makeRng, type Rng } from './rng';
import { populate, spawn, step, type FishAgent, type Tank, type World } from './behavior';
import type { FishGeometry } from './fish-mesh';
import type { SwimTraits } from './traits';

export interface FishKind {
  id: string;
  name: string;
  geometry: FishGeometry;
  /** The photo the model was cut from; becomes the texture. */
  texture: HTMLCanvasElement | HTMLImageElement | ImageBitmap;
  traits: SwimTraits;
  count?: number;
  /** glTF textures are stored top row first; photos drawn to a canvas are not. */
  textureFlipY?: boolean;
}

export interface SceneOptions {
  tank?: Tank;
  seed?: number;
  onPick?: (kindId: string | null) => void;
}

/** A 36 x 18 x 18 inch tank, filled to 90%. Used when no real tank is given. */
export const DEMO_TANK: Tank = { length: 91, height: 41, depth: 46 };

const SAND = 4;
/** Where y = 0 of the behaviour model sits: just above the highest sand. */
const FLOOR = SAND * 1.5;

interface Swimmer {
  agent: FishAgent;
  mesh: THREE.Mesh;
  uniforms: { uTailPhase: { value: number }; uTailAmp: { value: number }; uBend: { value: number } };
}

export class TankScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private world: World;
  private rng: Rng;
  private swimmers: Swimmer[] = [];
  private kinds = new Map<string, { kind: FishKind; geometry: THREE.BufferGeometry; texture: THREE.Texture }>();
  private clock = new THREE.Clock();
  private frame = 0;
  private time = { value: 0 };
  private bubbles!: THREE.Points;
  private bubbleSpeed: number[] = [];
  private raycaster = new THREE.Raycaster();
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(private container: HTMLElement, private options: SceneOptions = {}) {
    const tank = options.tank ?? DEMO_TANK;
    this.rng = makeRng(options.seed ?? 69);
    this.world = { tank, fish: [] };

    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 2000);
    this.camera.position.set(0, tank.height * 0.7, tank.length * 1.05);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, tank.height * 0.45, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = tank.length * 0.4;
    this.controls.maxDistance = tank.length * 2.6;
    this.controls.maxPolarAngle = Math.PI * 0.62;

    this.buildTank(tank);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.renderer.domElement.addEventListener('click', this.onClick);
    this.renderer.setAnimationLoop(this.tick);
  }

  // -------------------------------------------------------------------------
  // Fish
  // -------------------------------------------------------------------------

  addKind(kind: FishKind): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(kind.geometry.positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(kind.geometry.uvs, 2));
    geometry.setAttribute('along', new THREE.BufferAttribute(kind.geometry.along, 1));
    geometry.setIndex(new THREE.BufferAttribute(kind.geometry.indices, 1));
    geometry.computeVertexNormals();
    const texture = new THREE.Texture(kind.texture);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = kind.textureFlipY ?? true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;

    // The body's real proportions, so a deep-bodied discus keeps its distance.
    const traits = { ...kind.traits, bodyDepth: kind.geometry.height, bodyWidth: Math.max(0.08, kind.geometry.thickness) };
    this.kinds.set(kind.id, { kind: { ...kind, traits }, geometry, texture });
    const fresh = populate(this.world.tank, [{ id: kind.id, traits, ...(kind.count ? { count: kind.count } : {}) }], this.rng);
    for (const agent of fresh.fish) this.addSwimmer(agent);
  }

  /** One more of a kind already in the tank. */
  addOne(kindId: string): void {
    const k = this.kinds.get(kindId);
    if (!k) return;
    const mate = this.swimmers.find((s) => s.agent.group === kindId)?.agent.pos;
    const n = this.swimmers.filter((s) => s.agent.group === kindId).length;
    this.addSwimmer(spawn(`${kindId}#${n}`, kindId, k.kind.traits, this.world.tank, this.rng, mate));
  }

  removeKind(kindId: string): void {
    for (const s of this.swimmers.filter((x) => x.agent.group === kindId)) {
      this.scene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    }
    this.swimmers = this.swimmers.filter((x) => x.agent.group !== kindId);
    this.world.fish = this.world.fish.filter((f) => f.group !== kindId);
    const k = this.kinds.get(kindId);
    k?.geometry.dispose(); k?.texture.dispose();
    this.kinds.delete(kindId);
  }

  kindIds(): string[] { return [...this.kinds.keys()]; }

  private addSwimmer(agent: FishAgent): void {
    const k = this.kinds.get(agent.group)!;
    const uniforms = { uTailPhase: { value: 0 }, uTailAmp: { value: 0.6 }, uBend: { value: 0 } };
    const material = new THREE.MeshStandardMaterial({
      map: k.texture, roughness: 0.42, metalness: 0.08, side: THREE.DoubleSide,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute float along;
uniform float uTailPhase;
uniform float uTailAmp;
uniform float uBend;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
// Carangiform body wave: little at the head, most at the tail, travelling
// backwards along the body. Plus a bend into the current turn. Spec 069.
float tailward = 1.0 - along;
float envelope = 0.03 + 0.97 * tailward * tailward;
transformed.z += uTailAmp * 0.085 * envelope * sin(uTailPhase - tailward * 5.2);
transformed.z += uBend * transformed.x * transformed.x;`);
    };
    const mesh = new THREE.Mesh(k.geometry, material);
    mesh.castShadow = true;
    mesh.userData.kindId = agent.group;
    mesh.scale.setScalar(agent.traits.lengthCm);
    this.scene.add(mesh);
    this.world.fish.push(agent);
    this.swimmers.push({ agent, mesh, uniforms });
  }

  // -------------------------------------------------------------------------
  // Set dressing
  // -------------------------------------------------------------------------

  private buildTank(t: Tank): void {
    const { length: L, height: H, depth: D } = t;
    const water = new THREE.Color('#1f5c6b');
    this.scene.background = new THREE.Color('#0a2630');
    this.scene.fog = new THREE.FogExp2(water, 0.0042);

    this.scene.add(new THREE.HemisphereLight('#bfe9ff', '#5a4a33', 1.2));
    const sun = new THREE.DirectionalLight('#fff4dd', 2.2);
    sun.position.set(L * 0.2, H * 3, D * 0.4);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -L * 0.6; sc.right = L * 0.6; sc.top = D * 0.7; sc.bottom = -D * 0.7; sc.near = 1; sc.far = H * 6;
    sun.shadow.radius = 4;
    this.scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight('#7fd3ff', 0.6);
    rim.position.set(-L, H, -D);
    this.scene.add(rim);

    // Substrate: gently rolling sand, with caustics painted on in the shader.
    const sandGeo = new THREE.PlaneGeometry(L, D, 96, 48);
    sandGeo.rotateX(-Math.PI / 2);
    const pos = sandGeo.attributes.position!;
    const colors: number[] = [];
    const rng = makeRng(7);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const backSlope = ((-z / D) + 0.5) * SAND * 0.9;
      const y = SAND * 0.5 + backSlope + Math.sin(x * 0.21) * 0.35 + Math.cos(z * 0.33 + x * 0.05) * 0.4 + rng() * 0.12;
      pos.setY(i, y);
      const g = 0.86 + rng() * 0.12;
      colors.push(0.62 * g, 0.52 * g, 0.36 * g);
    }
    sandGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    sandGeo.computeVertexNormals();
    const sandMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    sandMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWorld;
uniform float uTime;
float caustic(vec2 p) {
  float c = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    p += vec2(sin(p.y * 0.9 + uTime * (0.6 + fi * 0.2)), cos(p.x * 0.8 - uTime * (0.5 + fi * 0.15)));
    c += 1.0 / (1.0 + 6.0 * abs(sin(p.x * 0.7 + p.y * 0.6)));
  }
  return c / 3.0;
}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.55, 0.75, 0.8) * pow(caustic(vWorld.xz * 0.16), 3.0) * 0.55;`);
    };
    // A bed under the rolling surface, so the front glass shows sand, not a gap.
    const bed = new THREE.Mesh(new THREE.BoxGeometry(L, SAND * 0.4, D), new THREE.MeshStandardMaterial({ color: '#8f7a58', roughness: 1 }));
    bed.position.y = SAND * 0.2;
    this.scene.add(bed);
    const sand = new THREE.Mesh(sandGeo, sandMat);
    sand.receiveShadow = true;
    sand.position.y = 0;
    this.scene.add(sand);

    // Back wall: dark, so the fish read against it.
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(L, H + FLOOR + 2),
      new THREE.MeshStandardMaterial({ color: '#2b6f7c', roughness: 1 }),
    );
    back.position.set(0, (H + FLOOR + 2) / 2, -D / 2 + 0.05);
    back.receiveShadow = true;
    this.scene.add(back);

    // Glass: faint panes and bright edges.
    const box = new THREE.BoxGeometry(L, H + FLOOR + 2, D);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: '#cfefff', transparent: true, opacity: 0.55 }),
    );
    edges.position.y = (H + FLOOR + 2) / 2;
    this.scene.add(edges);
    const glass = new THREE.Mesh(box, new THREE.MeshStandardMaterial({
      color: '#a9dcef', transparent: true, opacity: 0.06, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.BackSide,
    }));
    glass.position.copy(edges.position);
    this.scene.add(glass);

    // Water surface, seen from below.
    const surface = new THREE.Mesh(
      new THREE.PlaneGeometry(L, D),
      new THREE.MeshStandardMaterial({ color: '#8fd6ea', transparent: true, opacity: 0.18, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false }),
    );
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = H + FLOOR;
    this.scene.add(surface);

    // Rocks.
    const rockMat = new THREE.MeshStandardMaterial({ color: '#6f6a60', roughness: 0.9, flatShading: true });
    const rocks: [number, number, number, number][] = [[-0.32, -0.25, 7, 0], [-0.22, -0.3, 4.5, 1], [0.3, -0.2, 6, 2], [0.38, 0.05, 3.2, 3]];
    for (const [fx, fz, r, s] of rocks) {
      const g = new THREE.IcosahedronGeometry(r, 1);
      const rr = makeRng(11 + s);
      const p = g.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const k = 0.78 + rr() * 0.4;
        p.setXYZ(i, p.getX(i) * k * 1.3, Math.max(-r * 0.2, p.getY(i) * k * 0.8), p.getZ(i) * k);
      }
      g.computeVertexNormals();
      const rock = new THREE.Mesh(g, rockMat);
      rock.position.set(fx * L, SAND * 0.9, fz * D);
      rock.rotation.y = rr() * Math.PI;
      rock.castShadow = true; rock.receiveShadow = true;
      this.scene.add(rock);
    }

    // Plants: ribbons that sway.
    const plantMat = new THREE.MeshStandardMaterial({ color: '#3f8f4f', roughness: 0.7, side: THREE.DoubleSide });
    plantMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
float h = max(0.0, transformed.y);
vec4 wp = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
transformed.x += sin(uTime * 0.9 + wp.x * 0.3 + h * 0.12) * h * h * 0.0035;
transformed.z += cos(uTime * 0.7 + wp.z * 0.4 + h * 0.1) * h * h * 0.002;`);
    };
    const prng = makeRng(23);
    for (let i = 0; i < 26; i++) {
      const h = H * (0.35 + prng() * 0.55);
      const g = new THREE.PlaneGeometry(1.1 + prng() * 0.8, h, 1, 10);
      g.translate(0, h / 2, 0);
      const leaf = new THREE.Mesh(g, plantMat);
      const cluster = i % 2 === 0 ? -0.4 : 0.12;
      leaf.position.set((cluster + prng() * 0.22) * L, SAND * 0.8, (-0.42 + prng() * 0.2) * D);
      leaf.rotation.y = prng() * Math.PI;
      leaf.castShadow = true;
      this.scene.add(leaf);
    }

    // Bubbles from a stone in the back corner.
    const n = 70;
    const bp = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      bp[i * 3] = L * 0.42 + (prng() - 0.5) * 1.5;
      bp[i * 3 + 1] = SAND + prng() * H;
      bp[i * 3 + 2] = -D * 0.4 + (prng() - 0.5) * 1.5;
      this.bubbleSpeed.push(6 + prng() * 6);
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    this.bubbles = new THREE.Points(bg, new THREE.PointsMaterial({ color: '#e6fbff', size: 0.7, transparent: true, opacity: 0.75 }));
    this.scene.add(this.bubbles);
  }

  // -------------------------------------------------------------------------
  // Loop
  // -------------------------------------------------------------------------

  private tick = (): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time.value += dt;
    this.frame++;

    // Fixed sub-steps keep the behaviour model stable at any frame rate.
    const sub = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < sub; i++) step(this.world, dt / sub, this.rng);

    const { length: L, depth: D } = this.world.tank;
    const yaw = new THREE.Quaternion(), pitch = new THREE.Quaternion(), roll = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(0, 0, 1), fwd = new THREE.Vector3(1, 0, 0);
    for (const s of this.swimmers) {
      const a = s.agent;
      s.mesh.position.set(a.pos.x - L / 2, a.pos.y + FLOOR, a.pos.z - D / 2);
      yaw.setFromAxisAngle(up, Math.atan2(-a.dir.z, a.dir.x));
      pitch.setFromAxisAngle(side, Math.asin(Math.max(-1, Math.min(1, a.dir.y))));
      roll.setFromAxisAngle(fwd, Math.max(-0.35, Math.min(0.35, -a.yawRate * 0.12)));
      s.mesh.quaternion.copy(yaw).multiply(pitch).multiply(roll);
      s.uniforms.uTailPhase.value = a.tailPhase;
      s.uniforms.uTailAmp.value = a.tailAmp;
      s.uniforms.uBend.value += (Math.max(-0.6, Math.min(0.6, a.yawRate * 0.18)) - s.uniforms.uBend.value) * 0.15;
    }

    const bp = this.bubbles.geometry.attributes.position as THREE.BufferAttribute;
    const top = this.world.tank.height + FLOOR;
    for (let i = 0; i < bp.count; i++) {
      let y = bp.getY(i) + this.bubbleSpeed[i]! * dt;
      if (y > top) y = SAND;
      bp.setY(i, y);
      bp.setX(i, bp.getX(i) + Math.sin(this.time.value * 3 + i) * 0.01);
    }
    bp.needsUpdate = true;

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private onClick = (e: MouseEvent): void => {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(p, this.camera);
    const hit = this.raycaster.intersectObjects(this.swimmers.map((s) => s.mesh), false)[0];
    this.options.onPick?.(hit ? (hit.object.userData.kindId as string) : null);
  };

  resize(): void {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Point the camera at a preset framing. */
  view(which: 'front' | 'top' | 'corner'): void {
    const { length: L, height: H } = this.world.tank;
    if (which === 'front') this.camera.position.set(0, H * 0.7, L * 1.05);
    if (which === 'top') this.camera.position.set(0, H * 3, L * 0.25);
    if (which === 'corner') this.camera.position.set(L * 0.95, H * 1.1, L * 0.95);
    this.controls.target.set(0, H * 0.45, 0);
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('click', this.onClick);
    this.controls.dispose();
    for (const id of [...this.kinds.keys()]) this.removeKind(id);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
