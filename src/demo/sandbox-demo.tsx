/**
 * A standalone demo of the 3D tank sandbox - spec 069 (FR-X01).
 *
 * No account, no database, no service worker: the same `SandboxView` the app
 * uses, fed with Fish2tank's own photos and with catalog facts copied
 * verbatim into `demo-facts.json` by `scripts/build-demo-facts.mjs`.
 * Build with `npm run demo:sandbox`; output lands in `dist-demo/`.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../app.css';
import SandboxView, { type PresetFish } from '../ui/sandbox/SandboxView';
import type { SpeciesFacts } from '../sim3d/traits';
import { DEMO_TANK } from '../sim3d/scene';
import factsJson from './demo-facts.json';

import panther from '../data/seed/assets/the-panther.jpg?url';
import neon from '../data/seed/assets/portraits/sp_neon_tetra.jpg?url';
import danio from '../data/seed/assets/portraits/sp_danio_rerio.jpg?url';
import cory from '../data/seed/assets/portraits/sp_corydoras_aeneus.jpg?url';
import loach from '../data/seed/assets/portraits/sp_botia_macracantha.jpg?url';
import betta from '../data/seed/assets/portraits/sp_betta.jpg?url';
import clown from '../data/seed/assets/portraits/sp_amphiprion_ocellaris.jpg?url';
import tang from '../data/seed/assets/portraits/sp_acanthurus_guttatus.jpg?url';
import oscar from '../data/seed/assets/portraits/sp_astronotus_ocellatus.jpg?url';
import discus from '../data/seed/assets/portraits/sp_symphysodon_aequifasciatus.jpg?url';
import cardinal from '../data/seed/assets/portraits/sp_paracheirodon_axelrodi.jpg?url';
import barramundi from './reference/barramundi.glb?url';

// Spec 070: AI-made models for the demo's fish, written by `npm run models:demo`.
// A fish with no file here uses the quick on-device model, and its card says so.
const MODELS = import.meta.glob('./models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const modelFor = (id: string) => MODELS[`./models/${id}.glb`];

type Row = SpeciesFacts & { tankBaseLengthIn?: number; tankBaseWidthIn?: number; credit?: string };
const FACTS = (factsJson as { species: Record<string, Row> }).species;

function fish(id: string, src: string, extra: Partial<PresetFish> = {}): PresetFish {
  const row = FACTS[id]!;
  const facts: SpeciesFacts = {
    ...(row.commonName ? { commonName: row.commonName } : {}),
    ...(row.waterZone ? { waterZone: row.waterZone } : {}),
    ...(row.adultSizeIn ? { adultSizeIn: row.adultSizeIn } : {}),
    ...(row.social ? { social: row.social } : {}),
  };
  const glb = modelFor(extra.id ?? id);
  return { id, name: row.commonName ?? id, src, facts, ...(glb ? { glb } : {}), ...(row.credit ? { credit: row.credit } : {}), ...extra };
}

// Boxes around each fish, in the photo's own pixels - what a keeper would drag.
const COMMUNITY: PresetFish[] = [
  fish('sp_neon_tetra', neon, { rect: { x: 50, y: 50, w: 380, h: 200 } }),
  fish('sp_danio_rerio', danio, { rect: { x: 65, y: 35, w: 390, h: 120 }, count: 6 }),
  fish('sp_symphysodon_aequifasciatus', discus, { rect: { x: 70, y: 20, w: 330, h: 300 } }),
  fish('sp_botia_macracantha', loach, { rect: { x: 5, y: 70, w: 465, h: 200 } }),
  // The catalog says "in a pair"; two male bettas fight, so the demo shows one.
  fish('sp_betta', betta, { count: 1 }),
];

// A 6 x 2 x 2 ft tank, the demo's own choice: a 24-inch adult needs room to
// turn, and no catalog field gives a tank height.
const PANTHER_TANK = { length: 183, depth: 61, height: 56 };
const PANTHER: PresetFish[] = [
  fish('sp_jaguar_cichlid', panther, {
    id: 'the-panther',
    name: 'The Panther',
    rect: { x: 430, y: 340, w: 760, h: 390 },
    credit: 'Photo: the Panther, from Fish2tank\u2019s own docs',
  }),
];

// A ready-made 3D fish (Khronos glTF sample "BarramundiFish", CC0), NOT made
// from a photo. It shows what a real mesh looks like going through the same
// GLB path the AI engine uses, until that engine has a key (spec 070).
const REFERENCE: PresetFish[] = [{
  id: 'reference-barramundi',
  name: 'Barramundi (reference model)',
  src: '',
  glb: barramundi,
  facts: { waterZone: 'mid', adultSizeIn: 12 },
  count: 3,
  credit: 'Model: Khronos glTF sample BarramundiFish, CC0. Not made from a photo; adult size set by the demo.',
}];

const SAMPLES: PresetFish[] = [
  fish('sp_amphiprion_ocellaris', clown),
  fish('sp_acanthurus_guttatus', tang),
  fish('sp_astronotus_ocellatus', oscar),
  fish('sp_paracheirodon_axelrodi', cardinal, { rect: { x: 60, y: 30, w: 300, h: 95 } }),
  // Kept on purpose: a brown fish on brown gravel is the case the cut-out
  // cannot separate, and the sandbox should be seen saying so.
  fish('sp_corydoras_aeneus', cory, { rect: { x: 115, y: 80, w: 330, h: 115 } }),
];

const SCENES = {
  community: { label: 'Community tank', blurb: 'Five catalog fish, each built from one photo.' },
  panther: { label: 'The Panther', blurb: 'Your Panther photo as a Jaguar Cichlid at its catalog adult size of 24 inches.' },
  reference: { label: 'Reference 3D fish', blurb: 'A professionally made 3D fish, loaded the same way an AI-made model will be, to show the look the AI engine aims for.' },
  yours: { label: 'Make your own', blurb: 'Upload a fish photo, or try one from Fish2tank, and watch the cut-out become a model.' },
} as const;
type SceneId = keyof typeof SCENES;

function initialScene(): SceneId {
  const h = location.hash.replace('#', '');
  return h in SCENES ? (h as SceneId) : 'community';
}

function Demo() {
  const [scene, setScene] = useState<SceneId>(initialScene);
  return (
    <main className="stack" style={{ maxWidth: 'var(--content-max)', margin: '0 auto', padding: 'var(--space-4)' }}>
      <header className="stack">
        <h1>Fish2tank · 3D tank</h1>
        <p className="muted small">One photo in, one swimming fish out. Behaviour comes from the catalog: water level, adult size, and whether it shoals.</p>
        <div className="chips" role="tablist">
          {(Object.keys(SCENES) as SceneId[]).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="chip"
              aria-pressed={scene === id}
              onClick={() => { setScene(id); history.replaceState(null, '', `#${id}`); }}
            >
              {SCENES[id].label}
            </button>
          ))}
        </div>
        <p className="small">{SCENES[scene].blurb}</p>
      </header>
      {scene === 'community' && (
        <SandboxView key="community" presets={COMMUNITY} tank={DEMO_TANK} tankNote="A 36 × 18 × 18 in tank." samples={SAMPLES} />
      )}
      {scene === 'panther' && (
        <SandboxView
          key="panther"
          presets={PANTHER}
          tank={PANTHER_TANK}
          tankNote="A 72 × 24 × 24 in tank, the demo's choice, so a 24-inch adult has room to turn."
          samples={SAMPLES}
        />
      )}
      {scene === 'reference' && (
        <SandboxView key="reference" presets={REFERENCE} tank={DEMO_TANK} tankNote="A 36 × 18 × 18 in tank." samples={SAMPLES} />
      )}
      {scene === 'yours' && <SandboxView key="yours" presets={[]} tank={DEMO_TANK} samples={SAMPLES} />}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
