/**
 * The tank, as a place - spec 069, FR-G01 / FR-G02.
 *
 * One component draws both the aquarium window at the top of a tank screen and
 * the full-screen showcase. Like `TankViewer` it takes PROPS ONLY: the shared
 * page has no database, and the scene must look the same to the guest as it
 * does to the keeper.
 *
 * WHY DOM AND CSS, NOT A CANVAS. Every moving thing here is a `transform` or
 * an `opacity` driven by a CSS animation, so it runs on the compositor, keeps
 * running smoothly while React is busy, and - the deciding reason - stops dead
 * under the app's existing blanket reduced-motion rule (FR-R04) without a
 * second code path to forget. Each fish is also a real button with a real
 * label, which a canvas would have had to fake.
 *
 * The layers, back to front: water, light shafts, back plants, far fish, haze,
 * mid fish, sand and caustics, front plants, near fish, bubbles, marine snow.
 * Fish sit BETWEEN the plant layers, which is most of what makes it read as a
 * volume of water rather than a picture with stickers on it.
 */
import { memo, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { placeSwimmers, type Swimmer, type SwimmerOptions } from './swimmers';
import type { ViewerResident } from '../tank/TankViewer';
import { TileArt } from '../TileArt';

export interface AquariumSceneProps {
  residents: ViewerResident[];
  /** `window` is the hero on a tank screen; `showcase` is the full-screen one. */
  variant: 'window' | 'showcase';
  /** Absent: fish are decoration with a label, not buttons. */
  onSelect?: (swimmer: Swimmer) => void;
  /** The holdings currently on the placard, which stop and glow. */
  selectedHoldings?: string[];
  options?: SwimmerOptions;
  /** Slotted above the scene, under the vignette: the window's title block. */
  children?: ReactNode;
  className?: string;
  label: string;
}

/* Timings here are UNITLESS factors. The stylesheet multiplies them by a
   time-unit token, so src/ui still carries no duration literal (PRD 7.3) and
   one token slows or speeds the whole scene.

   Fixed positions, not random ones: a scene that rearranged its bubbles on
   every render would visibly jump each time a resident changed. */
const BUBBLES = [
  { x: 8, s: 0.6, d: 9, t: -2 }, { x: 9, s: 0.4, d: 7, t: -5 }, { x: 10, s: 0.8, d: 11, t: -8 },
  { x: 47, s: 0.5, d: 10, t: -1 }, { x: 48.5, s: 0.35, d: 8, t: -6 },
  { x: 83, s: 0.7, d: 12, t: -3 }, { x: 84, s: 0.45, d: 9, t: -7 }, { x: 85.5, s: 0.55, d: 10.5, t: -10 },
  { x: 27, s: 0.3, d: 13, t: -4 }, { x: 66, s: 0.3, d: 14, t: -9 },
];

export const AquariumScene = memo(function AquariumScene({
  residents, variant, onSelect, selectedHoldings, options, children, className, label,
}: AquariumSceneProps) {
  const swimmers = useMemo(() => placeSwimmers(residents, options), [residents, options]);
  const byDepth = (d: Swimmer['depth']) => swimmers.filter((s) => s.depth === d);
  /*
   * One holding drawn several times would read out the same name several
   * times: ", swimmer 2 of 3" lets a screen-reader user tell the copies apart.
   */
  const copies = useMemo(() => {
    const total = new Map<string, number>();
    for (const s of swimmers) total.set(s.resident.holding.id, (total.get(s.resident.holding.id) ?? 0) + 1);
    const seen = new Map<string, number>();
    const out = new Map<string, string>();
    for (const s of swimmers) {
      const id = s.resident.holding.id;
      const n = total.get(id) ?? 1;
      const i = (seen.get(id) ?? 0) + 1;
      seen.set(id, i);
      if (n > 1) out.set(s.key, `, swimmer ${i} of ${n}`);
    }
    return out;
  }, [swimmers]);
  /*
   * Of the selected fish's copies, ONE is brought on stage: the nearest, so
   * the spotlight never lands on a speck at the back. The rest just pause.
   */
  const staged = useMemo(() => {
    if (!selectedHoldings?.length) return undefined;
    const rank: Record<Swimmer['depth'], number> = { near: 0, mid: 1, far: 2 };
    return swimmers
      .filter((s) => selectedHoldings.includes(s.resident.holding.id))
      .sort((a, b) => rank[a.depth] - rank[b.depth])[0]?.key;
  }, [swimmers, selectedHoldings]);

  return (
    <div
      className={['aqscene', `aqscene--${variant}`, className].filter(Boolean).join(' ')}
      role="group"
      aria-label={label}
    >
      <div className="aqscene__water" aria-hidden="true" />
      <div className="aqscene__rays" aria-hidden="true" />
      <div className="aqscene__surface" aria-hidden="true" />

      <div className="aqscene__plane aqscene__plane--back" aria-hidden="true">
        <Plants layer="back" />
      </div>
      <SwimPlane depth="far" swimmers={byDepth('far')} onSelect={onSelect} selected={selectedHoldings} staged={staged} copies={copies} />
      <div className="aqscene__haze" aria-hidden="true" />
      <SwimPlane depth="mid" swimmers={byDepth('mid')} onSelect={onSelect} selected={selectedHoldings} staged={staged} copies={copies} />

      <div className="aqscene__plane aqscene__plane--bed" aria-hidden="true">
        <div className="aqscene__bed" />
        <div className="aqscene__caustics" />
      </div>
      <div className="aqscene__plane aqscene__plane--front" aria-hidden="true">
        <Plants layer="front" />
      </div>
      <SwimPlane depth="near" swimmers={byDepth('near')} onSelect={onSelect} selected={selectedHoldings} staged={staged} copies={copies} />

      <div className="aqscene__bubbles" aria-hidden="true">
        {BUBBLES.map((b, i) => (
          <span
            key={i}
            className="aqscene__bubble"
            style={{ '--bx': b.x, '--bs': b.s, '--bd': b.d, '--bt': b.t } as CSSProperties}
          />
        ))}
      </div>
      <div className="aqscene__snow" aria-hidden="true" />
      <div className="aqscene__vignette" aria-hidden="true" />
      {children}
    </div>
  );
});

function SwimPlane({ depth, swimmers, onSelect, selected, staged, copies }: {
  depth: Swimmer['depth'];
  copies: Map<string, string>;
  swimmers: Swimmer[];
  onSelect?: (s: Swimmer) => void;
  selected?: string[];
  staged?: string;
}) {
  return (
    <div className={`aqscene__plane aqscene__plane--${depth}`}>
      {swimmers.map((s) => (
        <Fish key={s.key} swimmer={s} onSelect={onSelect} selected={selected?.includes(s.resident.holding.id) ?? false} staged={staged === s.key} copy={copies.get(s.key) ?? ''} />
      ))}
    </div>
  );
}

function Fish({ swimmer, onSelect, selected, staged, copy }: {
  swimmer: Swimmer;
  copy: string;
  onSelect?: (s: Swimmer) => void;
  selected: boolean;
  staged: boolean;
}) {
  const { resident } = swimmer;
  const ref = useRef<HTMLElement>(null);
  useStage(ref, staged, swimmer.depth);
  const style = {
    '--y': `${swimmer.y}%`,
    '--dur': swimmer.duration,
    '--delay': swimmer.delay,
    '--x0': swimmer.x0,
    '--x1': swimmer.x1,
    '--xs': swimmer.xs,
    '--bob': swimmer.bob,
  } as CSSProperties;

  const pictured = Boolean(resident.ownMediaId || resident.artUrl);
  const body = (
    <span className="fish__bob">
      {!pictured && (
        // Unidentified or unpictured: the fish exists, its face is unknown.
        // A silhouette in its own hue says exactly that and nothing more.
        <svg className="fish__ghost" viewBox="0 0 120 56" aria-hidden="true" focusable="false">
          <path d="M8 6 L30 24 Q52 2 84 6 Q112 12 116 28 Q112 44 84 50 Q52 54 30 32 L8 50 L16 28 Z" />
        </svg>
      )}
      <span className="fish__tail" />
      <span className="fish__fin" />
      <span className="fish__body">
        {resident.ownMediaId
          ? <TileArt mediaId={resident.ownMediaId} className="fish__img" />
          : resident.artUrl
            ? <img className="fish__img" src={resident.artUrl} alt="" loading="lazy" draggable={false} />
            : null}
        <span className="fish__sheen" />
      </span>
    </span>
  );

  const common = {
    className: `fish${pictured ? '' : ' fish--ghost'}${selected ? ' is-selected' : ''}${staged ? ' is-staged' : ''}`,
    style,
    'data-species': resident.speciesId,
  };

  if (!onSelect) return <span {...common} ref={ref} aria-hidden="true">{body}</span>;
  return (
    <button
      type="button"
      ref={ref as React.RefObject<HTMLButtonElement>}
      {...common}
      aria-label={`${resident.commonName}${resident.quantity > 1 ? `, ${resident.quantity} in the tank` : ''}${copy}`}
      aria-pressed={selected}
      onClick={() => onSelect(swimmer)}
    >
      {body}
    </button>
  );
}

/** A token's raw value, read from the stylesheet so src/ui names no value itself. */
function tokenRaw(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** A px length token, e.g. a --space-*. */
function token(name: string): number {
  const n = parseFloat(tokenRaw(name));
  return Number.isNaN(n) ? 0 : n;
}

/** A duration token, read from the stylesheet so src/ui names no time itself. */
export function tokenMs(name: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(raw);
  if (Number.isNaN(n)) return 0;
  return raw.endsWith('ms') ? n : n * 1000;
}

/** How much bigger a fish from each plane is drawn when it is on stage. */
const STAGE_SCALE: Record<Swimmer['depth'], number> = { near: 1, mid: 1.25, far: 1.65 };

/**
 * The spotlight: glide one fish from wherever its lap has it to a clear spot.
 *
 * A paused CSS animation freezes a fish wherever it happened to be - clipped
 * by the wall, mid-turn as a sliver, or under the placard - and a tour that
 * stops on something you cannot see is a broken tour. So the selected copy's
 * lap is paused and a Web Animation takes it, from its CURRENT transform, to
 * the centre-right of the tank facing forward, lifted only as far as needed
 * to clear the placard. It keeps its band of the water column otherwise.
 * Undone by gliding back to the paused spot and resuming the lap, so it
 * rejoins the swim exactly where it left it.
 *
 * Reduced motion gets the same placement with a zero-length glide.
 */
function useStage(ref: React.RefObject<HTMLElement>, staged: boolean, depth: Swimmer['depth']) {
  useEffect(() => {
    const el = ref.current;
    if (!staged || !el || typeof el.animate !== 'function') return;
    const scene = el.closest('.aqscene');
    if (!scene) return;

    const laps = el.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'aq-swim');
    const from = getComputedStyle(el).transform;
    laps.forEach((a) => a.pause());

    const W = scene.clientWidth;
    const f = STAGE_SCALE[depth];
    const size = el.offsetWidth * f;
    const x = 0.06 * W + 0.58 * (W - size) - (el.offsetWidth * (f - 1)) / 2;

    /*
     * Clear the placard by LAYOUT, not by on-screen rect: the placard springs
     * in from below, so a rect read now is up to 16px lower than where it
     * settles. offsetTop/offsetLeft ignore transforms, and the scene and the
     * placard share the showcase's origin. The fish's own drift (1.8cqh each
     * way) is added to the margin, because it keeps drifting once staged.
     */
    let dy = 0;
    const placard = scene.parentElement?.querySelector<HTMLElement>('.placard');
    if (placard) {
      const H = scene.clientHeight;
      const h = el.offsetHeight;
      // The spotlit body is drawn larger again inside the fish (--lens in
      // the stylesheet: more on a phone); the clearance counts that too.
      const lens = parseFloat(getComputedStyle(el).getPropertyValue('--lens')) || 1;
      const bottom = el.offsetTop + h / 2 + (h * f * lens) / 2 + 0.018 * H;
      const left = x - 0.06 * W - (el.offsetWidth * (f - 1)) / 2;
      const overlapsX = left < placard.offsetLeft + placard.offsetWidth && left + size > placard.offsetLeft;
      // A wider margin on a phone, where the lens sits closest to the card.
      const clear = placard.offsetTop - token(W < 700 ? '--space-5' : '--space-3');
      if (overlapsX && bottom > clear) dy = clear - bottom;
    }

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
      || document.documentElement.dataset.reducedMotion === 'true';
    const to = `translateX(${x}px) translateY(${dy}px) scale(${f})`;
    const glide = tokenMs('--duration-enter') * 1.6;
    const easing = tokenRaw('--ease-rise') || 'ease-out';
    const on = el.animate([{ transform: from }, { transform: to }], {
      duration: reduced ? 0 : glide, easing, fill: 'forwards',
    });

    return () => {
      const back = el.animate([{ transform: to }, { transform: from }], {
        duration: reduced ? 0 : glide * 0.6, easing, fill: 'forwards',
      });
      on.cancel();
      back.onfinish = () => {
        back.cancel();
        laps.forEach((a) => a.play());
      };
    };
  }, [ref, staged, depth]);
}

/**
 * Plant silhouettes. Drawn, not photographed, and the same in every tank: they
 * are set dressing for the light, and the setting (`data-scene`) decides how
 * many of them there are and what colour the water is.
 */
function Plants({ layer }: { layer: 'back' | 'front' }) {
  const blades = layer === 'back'
    ? [6, 14, 22, 58, 66, 74, 92]
    : [2, 10, 31, 79, 88, 97];
  return (
    <div className={`plants plants--${layer}`}>
      {blades.map((x, i) => (
        <span
          key={x}
          className="plant"
          style={{ '--plant-x': x, '--plant-h': (i % 3), '--plant-d': 6 + (i % 4), '--plant-t': -i * 1.3 } as CSSProperties}
        >
          <svg viewBox="0 0 40 120" preserveAspectRatio="none" focusable="false">
            <path d="M20 120 C 14 90, 26 70, 18 46 C 12 28, 22 12, 20 0 C 24 14, 30 30, 24 48 C 20 66, 30 88, 24 120 Z" />
            <path d="M20 120 C 6 100, 4 84, 0 64 C 8 80, 14 94, 22 106 Z" />
            <path d="M22 120 C 34 102, 36 88, 40 72 C 32 86, 28 98, 20 108 Z" />
          </svg>
        </span>
      ))}
    </div>
  );
}
