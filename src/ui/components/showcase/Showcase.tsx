/**
 * Showcase mode - spec 069, FR-G01.
 *
 * The tank, full screen, as an exhibit: the residents swim through the water
 * column they actually use, a tap puts a fish on the gallery placard, and the
 * tour walks the placard through every resident on its own, for a phone handed
 * to a guest or a tablet propped beside the real tank.
 *
 * Props only, like the rest of the viewer: the owner's screen and the public
 * shared page open the very same component.
 *
 * Exits are never hidden. Esc, the browser's back gesture and the close button
 * all leave, and the chrome that fades on idle comes back on the first touch.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { forDisplay, AGGRESSION_LABEL } from '@/domain/tank-stats';
import { AquariumScene } from './AquariumScene';
import { placeSwimmers, ZONE_WORDS, type Swimmer } from './swimmers';
import type { ViewerResident } from '../tank/TankViewer';
import { usePrefersReducedMotion } from '@/theme/ThemeProvider';
import {
  ArrowsInIcon, ArrowsOutIcon, PauseIcon, PlayIcon, XIcon,
} from '../Icons';

/** How long the chrome stays after the last touch, and a tour stop lasts. */
const IDLE_MS = 3500;
const TOUR_MS = 7000;

export interface ShowcaseProps {
  tankName: string;
  residents: ViewerResident[];
  /** "22 fish · 9 species": the one line under the title. */
  caption?: string;
  onClose: () => void;
  /** Where a placard may send its reader. Absent on the guest's page. */
  speciesHref?: (resident: ViewerResident) => string | undefined;
  /** Start the gallery tour as soon as it opens. */
  autoTour?: boolean;
}

export function Showcase({ tankName, residents, caption, onClose, speciesHref, autoTour = false }: ShowcaseProps) {
  const root = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const reduced = usePrefersReducedMotion();
  const [selected, setSelected] = useState<string>();
  const [touring, setTouring] = useState(autoTour);
  const [idle, setIdle] = useState(false);
  const [full, setFull] = useState(false);

  /* The same placement the scene uses, so the tour only ever stops on a fish
     that is actually on screen. */
  const options = useMemo(() => ({
    perHolding: 3,
    // Frame rate and legibility, not honesty: a phone held upright has a
    // third of a TV's water to swim in, and forty lenses on it is a pile.
    max: typeof innerWidth === 'number' && innerWidth < 700 ? 22 : 40,
  }), []);
  const swimmers = useMemo(() => placeSwimmers(residents, options), [residents, options]);
  const stops = useMemo(() => {
    const on = new Set(swimmers.map((s) => s.resident.holding.id));
    return forDisplay(residents).filter((r) => on.has(r.holding.id));
  }, [residents, swimmers]);
  const current = stops.find((r) => r.holding.id === selected);

  // ── Open and close ──────────────────────────────────────────────────────
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  /* Back closes it. An entry is pushed on open so the system back gesture -
     the first thing anybody tries on a phone - leaves the showcase, not the
     tank. Closing by any other route pops that entry again. */
  const closing = useRef(false);
  useEffect(() => {
    history.pushState({ showcase: true }, '');
    const onPop = () => { closing.current = true; onClose(); };
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      if (!closing.current && history.state?.showcase) history.back();
    };
  }, [onClose]);

  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    onClose();
  }, [onClose]);

  // ── Keep the screen on while it is being shown ──────────────────────────
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let gone = false;
    const take = async () => {
      try {
        if (document.visibilityState === 'visible' && 'wakeLock' in navigator) {
          lock = await navigator.wakeLock.request('screen');
          if (gone) void lock.release();
        }
      } catch { /* refused or unsupported: the showcase works without it */ }
    };
    void take();
    const onVis = () => { if (document.visibilityState === 'visible') void take(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // ── Full screen ─────────────────────────────────────────────────────────
  const canFull = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void root.current?.requestFullscreen().catch(() => undefined);
  };

  // ── Chrome that gets out of the way ─────────────────────────────────────
  const idleTimer = useRef<number>();
  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(idleTimer.current);
  }, [wake]);

  // ── Keys ────────────────────────────────────────────────────────────────
  const step = useCallback((dir: 1 | -1) => {
    if (stops.length === 0) return;
    const i = stops.findIndex((r) => r.holding.id === selected);
    const next = stops[(i + dir + stops.length) % stops.length];
    if (next) setSelected(next.holding.id);
  }, [stops, selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      wake();
      if (e.key === 'Escape') {
        if (selected) setSelected(undefined);
        else exit();
      } else if (e.key === 'ArrowRight') { setTouring(false); step(1); }
      else if (e.key === 'ArrowLeft') { setTouring(false); step(-1); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [exit, selected, step, wake]);

  // ── The gallery tour ────────────────────────────────────────────────────
  useEffect(() => {
    if (!touring || stops.length === 0) return;
    if (!selected) step(1);
    const t = window.setInterval(() => step(1), TOUR_MS);
    return () => window.clearInterval(t);
  }, [touring, stops.length, step, selected]);

  // ── Being inside: the planes move against each other ────────────────────
  useEffect(() => {
    const el = root.current;
    if (!el || reduced) return;
    let frame = 0;
    let tx = 0;
    let ty = 0;
    const apply = () => {
      frame = 0;
      el.style.setProperty('--look-x', tx.toFixed(3));
      el.style.setProperty('--look-y', ty.toFixed(3));
    };
    const queue = (x: number, y: number) => {
      tx = Math.max(-1, Math.min(1, x));
      ty = Math.max(-1, Math.min(1, y));
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      queue((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    };
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      // Held upright at about 45°, so that is "looking straight in".
      queue(e.gamma / 30, (e.beta - 45) / 30);
    };
    addEventListener('pointermove', onMove);
    addEventListener('deviceorientation', onTilt);
    return () => {
      removeEventListener('pointermove', onMove);
      removeEventListener('deviceorientation', onTilt);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [reduced]);

  const pick = useCallback((s: Swimmer) => {
    setTouring(false);
    setSelected((cur) => (cur === s.resident.holding.id ? undefined : s.resident.holding.id));
  }, []);

  const zone = current ? swimmers.find((s) => s.resident.holding.id === current.holding.id)?.zone : undefined;
  const zoneWords = zone ? ZONE_WORDS[zone] : undefined;
  const href = current && speciesHref ? speciesHref(current) : undefined;

  return createPortal(
    <div
      ref={root}
      className={`showcase${idle ? ' is-idle' : ''}${current ? ' has-placard' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${tankName}, showcase`}
      onPointerMove={wake}
      onPointerDown={wake}
    >
      <AquariumScene
        variant="showcase"
        residents={residents}
        options={options}
        onSelect={pick}
        selectedHolding={selected}
        label={`${tankName}. ${stops.length === 0 ? 'Nothing lives here yet.' : 'Tap a fish to meet it.'}`}
      />

      <header className="showcase__top">
        <div className="showcase__title">
          <span className="showcase__eyebrow">Now showing</span>
          <h2 className="showcase__name">{tankName}</h2>
          {caption && <span className="showcase__caption data">{caption}</span>}
        </div>
        <div className="showcase__tools">
          {stops.length > 0 && (
            <button
              type="button"
              className="showcase__tool"
              aria-pressed={touring}
              onClick={() => setTouring((t) => !t)}
            >
              {touring ? <PauseIcon size={20} weight="fill" aria-hidden="true" /> : <PlayIcon size={20} weight="fill" aria-hidden="true" />}
              <span>{touring ? 'Pause tour' : 'Gallery tour'}</span>
            </button>
          )}
          {canFull && (
            <button type="button" className="showcase__tool showcase__tool--icon" onClick={toggleFull}
              aria-label={full ? 'Leave full screen' : 'Full screen'}>
              {full ? <ArrowsInIcon size={20} aria-hidden="true" /> : <ArrowsOutIcon size={20} aria-hidden="true" />}
            </button>
          )}
          <button ref={closeBtn} type="button" className="showcase__tool showcase__tool--icon" onClick={exit}
            aria-label="Close showcase">
            <XIcon size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      {stops.length === 0 && (
        <p className="showcase__empty">Nothing lives in {tankName} yet. The water is ready when they are.</p>
      )}

      {stops.length > 0 && !current && (
        <p className="showcase__hint">Tap a fish to meet it</p>
      )}

      {current && (
        <aside className="placard" aria-live="polite" key={current.holding.id}>
          <span className="placard__index data">
            {stops.findIndex((r) => r.holding.id === current.holding.id) + 1} / {stops.length}
          </span>
          <h3 className="placard__name">{current.holding.rawLabel && !current.speciesId ? current.holding.rawLabel : current.commonName}</h3>
          {current.scientificName && <p className="placard__sci sci">{current.scientificName}</p>}
          <ul className="placard__facts">
            <li><span className="data">×{current.quantity}</span> in this tank</li>
            {zoneWords && <li>{zoneWords}</li>}
            {current.aggression && <li>{AGGRESSION_LABEL[current.aggression]}</li>}
            {current.adultSizeIn !== undefined && (
              <li>Grows to <span className="data">{Math.round(current.adultSizeIn)}″</span></li>
            )}
          </ul>
          <div className="placard__actions">
            <button type="button" className="placard__btn" onClick={() => { setTouring(false); step(-1); }} aria-label="Previous fish">‹</button>
            <button type="button" className="placard__btn" onClick={() => { setTouring(false); step(1); }} aria-label="Next fish">›</button>
            {href && <Link className="placard__link" to={href} onClick={() => { closing.current = true; }}>About this species</Link>}
            <button type="button" className="placard__close" onClick={() => { setTouring(false); setSelected(undefined); }}>
              Done
            </button>
          </div>
        </aside>
      )}
    </div>,
    document.body,
  );
}
