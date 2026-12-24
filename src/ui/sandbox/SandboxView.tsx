/**
 * The 3D tank sandbox - spec 069 (FR-X01).
 *
 * Shared by the in-app screen (`screens/Sandbox.tsx`) and the standalone demo
 * (`src/demo/sandbox-demo.tsx`), so the demo shows exactly the code that would
 * ship. It reads no database and writes nothing: a sandbox tank is a toy, not
 * a record (spec 069, out of scope).
 *
 * P6 IS VISIBLE HERE. Each fish's row says where its water level and size came
 * from - the catalog, or "not recorded", in which case the fish swims every
 * level and is drawn at a stated default size. Nothing is quietly made up.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { TankScene, DEMO_TANK } from '@/sim3d/scene';
import { readImage, buildFishModel, scaleRect, type FishModel } from '@/sim3d/pipeline';
import { traitsFor, type SpeciesFacts, type SwimTraits, DEFAULT_LENGTH_CM } from '@/sim3d/traits';
import type { Tank } from '@/sim3d/behavior';
import type { FishGeometry } from '@/sim3d/fish-mesh';
import { loadGlbFish } from '@/sim3d/load-glb';
import type { HostedEngine, Progress } from '@/sim3d/engines/hosted';
import type { Rect, RgbaImage } from '@/sim3d/segment';
import PhotoStep from './PhotoStep';

export interface PresetFish {
  id: string;
  name: string;
  /** Image URL. */
  src: string;
  /** A box around the fish, in the image file's own pixels. */
  rect?: Rect;
  /** A model already made by the AI engine (spec 070). Used instead of the quick model. */
  glb?: string;
  facts: SpeciesFacts;
  count?: number;
  credit?: string;
}

/** Which engine made a fish's body - spec 070. Shown on its card. */
type EngineUsed = 'ai' | 'quick';

interface Built {
  geometry: FishGeometry;
  texture: HTMLCanvasElement | HTMLImageElement | ImageBitmap;
  textureFlipY?: boolean;
  engine: EngineUsed;
}

interface InTank {
  id: string;
  name: string;
  engine: EngineUsed;
  traits: SwimTraits;
  count: number;
  credit?: string;
}

interface Props {
  presets?: PresetFish[];
  tank?: Tank;
  /** A line under the tank explaining where its size came from. */
  tankNote?: string;
  /** Offer "add a fish from a photo". */
  allowUpload?: boolean;
  /** Search the catalog for facts to attach to an uploaded fish (in-app only). */
  findFacts?: (query: string) => { label: string; facts: SpeciesFacts }[];
  /** Photos offered as "try one of these" in the add-a-fish step. */
  samples?: PresetFish[];
  /** The AI model engine, when this build has one and the person is signed in (spec 070). */
  aiEngine?: HostedEngine;
}

const ZONES: { value: '' | NonNullable<SpeciesFacts['waterZone']>; label: string }[] = [
  { value: '', label: 'Not recorded' },
  { value: 'top', label: 'Near the surface' },
  { value: 'mid', label: 'Mid-water' },
  { value: 'bottom', label: 'On the bottom' },
  { value: 'all-levels', label: 'Every level' },
];

export default function SandboxView({ presets = [], tank = DEMO_TANK, tankNote, allowUpload = true, findFacts, samples, aiEngine }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<TankScene | null>(null);
  const [fish, setFish] = useState<InTank[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [loading, setLoading] = useState(presets.length > 0);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const counter = useRef(0);

  const add = useCallback((id: string, name: string, built: Built, facts: SpeciesFacts, count?: number, credit?: string) => {
    const s = scene.current;
    if (!s) return;
    const traits = traitsFor(facts);
    const n = count ?? traits.groupSize;
    s.addKind({
      id, name, geometry: built.geometry, texture: built.texture, traits, count: n,
      ...(built.textureFlipY === false ? { textureFlipY: false } : {}),
    });
    setFish((f) => [...f, { id, name, traits, count: n, engine: built.engine, ...(credit ? { credit } : {}) }]);
  }, []);

  useEffect(() => {
    if (!host.current) return;
    let alive = true;
    try {
      scene.current = new TankScene(host.current, { tank, onPick: (id) => setPicked(id) });
    } catch {
      setError('This device could not start 3D graphics (WebGL), so the tank cannot be shown.');
      setLoading(false);
      return;
    }
    (async () => {
      for (const p of presets) {
        try {
          if (p.glb) {
            const glb = await loadGlbFish(await (await fetch(p.glb)).arrayBuffer());
            if (!alive) return;
            add(p.id, p.name, { geometry: glb.geometry, texture: glb.texture, textureFlipY: false, engine: 'ai' }, p.facts, p.count, p.credit);
            continue;
          }
          const { image, canvas, scale } = await readImage(p.src);
          if (!alive) return;
          const model = buildFishModel(image, p.rect ? { rect: scaleRect(p.rect, scale) } : {});
          add(p.id, p.name, { geometry: model.geometry, texture: canvas, engine: 'quick' }, p.facts, p.count, p.credit);
        } catch {
          // One unreadable photo should not stop the rest of the tank.
        }
      }
      if (alive) setLoading(false);
    })();
    return () => { alive = false; scene.current?.dispose(); scene.current = null; };
    // The scene is built once per mount; presets and tank are fixed for its life.
  }, []);

  const remove = (id: string) => {
    scene.current?.removeKind(id);
    setFish((f) => f.filter((x) => x.id !== id));
  };
  const plusOne = (id: string) => {
    scene.current?.addOne(id);
    setFish((f) => f.map((x) => (x.id === id ? { ...x, count: x.count + 1 } : x)));
  };

  return (
    <div className="sandbox">
      <div className="sandbox__stage">
        <div ref={host} className="sandbox__canvas" />
        {loading && <p className="sandbox__overlay small">Building fish from photos…</p>}
        {error && <p className="sandbox__overlay small">{error}</p>}
        <div className="sandbox__views">
          <button type="button" className="chip" onClick={() => scene.current?.view('front')}>Front</button>
          <button type="button" className="chip" onClick={() => scene.current?.view('corner')}>Corner</button>
          <button type="button" className="chip" onClick={() => scene.current?.view('top')}>Top</button>
        </div>
      </div>
      <p className="faint small">
        {Math.round(tank.length)} × {Math.round(tank.depth)} cm water, {Math.round(tank.height)} cm deep.
        {tankNote ? ` ${tankNote}` : ''} Drag to look around; tap a fish to find it in the list.
      </p>

      <ul className="sandbox__list">
        {fish.map((f) => (
          <li key={f.id} className={`card sandbox__fish${picked === f.id ? ' sandbox__fish--picked' : ''}`}>
            <div className="sandbox__fishhead">
              <strong>{f.name}</strong>
              <span className="muted small">× {f.count}</span>
            </div>
            <p className="small">{f.traits.zoneLabel}</p>
            <p className="small muted">
              {f.traits.sizeKnown
                ? `Shown at adult size, ${Math.round(f.traits.lengthCm)} cm`
                : `Adult size not recorded, so shown at ${DEFAULT_LENGTH_CM} cm`}
              {f.traits.schooling ? '. Shoals, so swims with its own kind.' : ''}
            </p>
            <p className="faint small">{f.engine === 'ai' ? 'AI model from the photo' : 'Quick model, made on this device'}</p>
            {f.credit && <p className="faint small">{f.credit}</p>}
            <div className="sandbox-row">
              <button type="button" className="chip" onClick={() => plusOne(f.id)}>Add one more</button>
              <button type="button" className="chip" onClick={() => remove(f.id)}>Take out</button>
            </div>
          </li>
        ))}
      </ul>

      {allowUpload && !error && (adding
        ? <AddFromPhoto
            findFacts={findFacts}
            samples={samples}
            {...(aiEngine ? { aiEngine } : {})}
            onCancel={() => setAdding(false)}
            onAdd={(name, built, facts, credit) => {
              counter.current++;
              add(`upload-${counter.current}`, name, built, facts, undefined, credit);
              setAdding(false);
            }}
          />
        : <button type="button" className="btn--primary" onClick={() => setAdding(true)}>Add a fish from a photo</button>)}
    </div>
  );
}

function AddFromPhoto({ onAdd, onCancel, findFacts, samples = [], aiEngine }: {
  onAdd: (name: string, built: Built, facts: SpeciesFacts, credit?: string) => void;
  onCancel: () => void;
  findFacts?: Props['findFacts'];
  samples?: PresetFish[];
  aiEngine?: HostedEngine;
}) {
  const [ai, setAi] = useState<{ built: Built } | null>(null);
  const [aiState, setAiState] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ image: RgbaImage; canvas: HTMLCanvasElement; rect?: Rect; sample?: PresetFish } | null>(null);
  const [model, setModel] = useState<FishModel | null>(null);
  const [name, setName] = useState('');
  const [zone, setZone] = useState<(typeof ZONES)[number]['value']>('');
  const [sizeIn, setSizeIn] = useState('');
  const [query, setQuery] = useState('');
  const [facts, setFacts] = useState<{ label: string; facts: SpeciesFacts } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const matches = findFacts && query.trim().length >= 2 ? findFacts(query).slice(0, 6) : [];
  const chosen: SpeciesFacts = facts?.facts ?? {
    ...(zone ? { waterZone: zone } : {}),
    ...(Number(sizeIn) > 0 ? { adultSizeIn: Number(sizeIn) } : {}),
  };

  return (
    <div className="card stack">
      <h2>Add a fish from a photo</h2>
      <p className="muted small">One fish, side on, works best. Nothing leaves your device: the model is built right here.</p>
      <input
        type="file"
        accept="image/*"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try { setPhoto(await readImage(file)); setAi(null); setAiState(null); setFacts(null); setError(null); } catch (err) { setError((err as Error).message); }
        }}
      />
      {samples.length > 0 && (
        <div className="chips" aria-label="Or try a photo from Fish2tank">
          {samples.map((p) => (
            <button
              type="button"
              key={p.id}
              className="chip"
              aria-pressed={photo?.sample?.id === p.id}
              onClick={async () => {
                try {
                  const read = await readImage(p.src);
                  setModel(null);
                  setAi(null); setAiState(null);
                  setPhoto({ ...read, ...(p.rect ? { rect: scaleRect(p.rect, read.scale) } : {}), sample: p });
                  setName(p.name);
                  setFacts({ label: p.name, facts: p.facts });
                } catch (err) { setError((err as Error).message); }
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="sandbox-warn small">{error}</p>}
      {photo && (
        <PhotoStep
          key={photo.sample?.id ?? 'upload'}
          image={photo.image}
          canvas={photo.canvas}
          {...(photo.rect ? { initialRect: photo.rect } : {})}
          onModel={setModel}
        />
      )}
      {photo && (
        <>
          <label className="stack small">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="The Panther" />
          </label>
          {(findFacts || photo.sample) && (
            <label className="stack small">
              Which species is it? (sets how it swims)
              <input
                value={facts ? facts.label : query}
                readOnly={!findFacts}
                onChange={(e) => { setFacts(null); setQuery(e.target.value); }}
                placeholder="Search the catalog"
              />
              {!facts && matches.length > 0 && (
                <div className="chips">
                  {matches.map((m) => (
                    <button type="button" key={m.label} className="chip" onClick={() => setFacts(m)}>{m.label}</button>
                  ))}
                </div>
              )}
            </label>
          )}
          {!facts && (
            <div className="sandbox-row">
              <label className="stack small">
                Where does it swim?
                <select value={zone} onChange={(e) => setZone(e.target.value as typeof zone)}>
                  {ZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
                </select>
              </label>
              <label className="stack small">
                Adult length (inches)
                <input inputMode="decimal" value={sizeIn} onChange={(e) => setSizeIn(e.target.value)} placeholder="Not recorded" />
              </label>
            </div>
          )}
        </>
      )}
      {photo && aiEngine && (
        <div className="sandbox-row">
          <button
            type="button"
            className="chip"
            disabled={aiState !== null && !ai && !aiState.startsWith('⚠')}
            onClick={async () => {
              const labels: Record<Parameters<Progress>[0], string> = {
                uploading: 'Uploading the photo…',
                queued: 'Waiting for the AI model service…',
                working: 'The AI is imagining the other sides and building the model…',
                downloading: 'Downloading the model…',
              };
              setAiState(labels.uploading);
              try {
                const blob = await new Promise<Blob>((res, rej) => photo.canvas.toBlob((b) => (b ? res(b) : rej(new Error('That photo could not be read.'))), 'image/jpeg', 0.92));
                const glb = await aiEngine.generate(blob, 'trellis', (stage) => setAiState(labels[stage]));
                const fish = await loadGlbFish(glb);
                setAi({ built: { geometry: fish.geometry, texture: fish.texture, textureFlipY: false, engine: 'ai' } });
                setAiState('AI model ready. It will be used for this fish.');
              } catch (err) {
                setAiState(`⚠ ${(err as Error).message}`);
              }
            }}
          >
            {ai ? 'AI model made' : 'Make an AI model'}
          </button>
          <span className="muted small">{aiState ?? 'Better looking. Takes about a minute, and sends the photo to an AI model service.'}</span>
        </div>
      )}
      <div className="sandbox-row">
        <button
          type="button"
          className="btn--primary"
          // A cut-out that found nothing would put an invisible fish in the tank.
          disabled={!photo || ((!model || model.segmentation.coverage < 0.03) && !ai)}
          onClick={() => {
            if (!photo) return;
            const built: Built | undefined = ai?.built
              ?? (model ? { geometry: model.geometry, texture: photo.canvas, engine: 'quick' } : undefined);
            if (built) onAdd(name.trim() || facts?.label || 'My fish', built, chosen, photo.sample?.credit);
          }}
        >
          Put it in the tank
        </button>
        <button type="button" className="btn--ghost" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
