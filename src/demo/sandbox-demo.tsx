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
  return { id, name: row.commonName ?? id, src, facts, ...(row.credit ? { credit: row.credit } : {}), ...extra };
}

// Boxes around each fish, in the photo's own pixels - what a keeper would drag.
const COMMUNITY: PresetFish[] = [
  fish('sp_neon_tetra', neon, { rect: { x: 50, y: 50, w: 380, h: 200 } }),
  fish('sp_danio_rerio', danio, { rect: { x: 65, y: 35, w: 390, h: 120 }, count: 6 }),
  fish('sp_corydoras_aeneus', cory, { rect: { x: 115, y: 80, w: 330, h: 115 }, count: 5 }),
  fish('sp_botia_macracantha', loach, { rect: { x: 5, y: 70, w: 465, h: 200 } }),
  // The catalog says "in a pair"; two male bettas fight, so the demo shows one.
  fish('sp_betta', betta, { count: 1 }),
];

const jag = FACTS.sp_jaguar_cichlid!;
const PANTHER_TANK = {
  length: (jag.tankBaseLengthIn ?? 48) * 2.54,
  depth: (jag.tankBaseWidthIn ?? 15) * 2.54,
  height: 46,
};
const PANTHER: PresetFish[] = [
  fish('sp_jaguar_cichlid', panther, {
    name: 'The Panther',
    rect: { x: 430, y: 340, w: 760, h: 390 },
    credit: 'Photo: the Panther, from Fish2tank\u2019s own docs',
  }),
];

const SAMPLES: PresetFish[] = [
  fish('sp_amphiprion_ocellaris', clown),
  fish('sp_acanthurus_guttatus', tang),
  fish('sp_astronotus_ocellatus', oscar),
  fish('sp_symphysodon_aequifasciatus', discus, { rect: { x: 70, y: 20, w: 330, h: 300 } }),
  fish('sp_paracheirodon_axelrodi', cardinal, { rect: { x: 60, y: 30, w: 300, h: 95 } }),
];

const SCENES = {
  community: { label: 'Community tank', blurb: 'Five catalog fish, each built from one photo.' },
  panther: { label: 'The Panther', blurb: 'A Jaguar Cichlid at its catalog adult size, in the catalog\u2019s tank footprint.' },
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
          tankNote="Footprint from the catalog's 48 × 15 in; the height is the demo's choice, since none is recorded."
          samples={SAMPLES}
        />
      )}
      {scene === 'yours' && <SandboxView key="yours" presets={[]} tank={DEMO_TANK} samples={SAMPLES} />}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>);
