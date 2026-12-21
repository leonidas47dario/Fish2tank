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

/*
 * How the showcase was last reached for: a key or a pointer. Read from the
 * last input event, not from :focus-visible on the opener, which Chrome
 * keeps set on a button that got its focus back after Esc, so a later
 * mouse click on it would still count as a keyboard open.
 */
let lastInput: 'keyboard' | 'pointer' = 'pointer';
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', () => { lastInput = 'keyboard'; }, true);
  document.addEventListener('pointerdown', () => { lastInput = 'pointer'; }, true);
}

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

/**
 * iOS will not deliver device tilt until the page asks, and only from inside a
 * user gesture - so the first touch in the showcase asks. Once; a refusal
 * leaves pointer parallax and everything else working.
 */
let tiltAsked = false;
function askToTilt() {
  if (tiltAsked) return;
  tiltAsked = true;
  const D = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceOrientationEvent;
  void D?.requestPermission?.().catch(() => undefined);
}

interface Stop {
  /** The species id, or the holding id for a fish with no species. */
  id: string;
  /** The holding whose names and facts the placard reads. */
  lead: ViewerResident;
  holdings: string[];
  /** Every fish of this kind in the tank, across its holdings. */
  quantity: number;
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
  /*
   * One stop per SPECIES, not per holding. Two holdings of green severum are
   * a bookkeeping fact (bought on different days); to a visitor, two
   * placards for the same fish read as a mistake. Unidentified holdings have
   * no species to share and stay a stop each.
   */
  const stops = useMemo<Stop[]>(() => {
    const on = new Set(swimmers.map((s) => s.resident.holding.id));
    const byKey = new Map<string, Stop>();
    for (const r of forDisplay(residents)) {
      if (!on.has(r.holding.id)) continue;
      const id = r.speciesId ?? r.holding.id;
      const stop = byKey.get(id);
      if (stop) {
        stop.holdings.push(r.holding.id);
        stop.quantity += r.quantity;
      } else {
        byKey.set(id, { id, lead: r, holdings: [r.holding.id], quantity: r.quantity });
      }
    }
    return [...byKey.values()];
  }, [residents, swimmers]);
  const stopOf = useCallback(
    (holdingId: string) => stops.find((st) => st.holdings.includes(holdingId))?.id,
    [stops],
  );
  const current = stops.find((st) => st.id === selected);

  // ── Open and close ──────────────────────────────────────────────────────
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    /* A modal in fact, not only in ARIA: the app behind is made inert, so Tab
       cannot wander into a screen nobody can see. The showcase is portalled
       to <body>, outside #root, which is what lets it stay live. Every other
       child of <body> goes inert, not only #root, and Tab wraps below. */
    const self = root.current;
    const others = [...document.body.children]
      .filter((el): el is HTMLElement => el instanceof HTMLElement && el !== self && !el.inert);
    others.forEach((el) => { el.inert = true; });
    /* Opened from the keyboard, focus lands on Close, where a keyboard user
       expects it. Opened by mouse or touch, it lands on the dialog itself:
       a focused Close counts as :focus-visible in Chrome and would keep the
       chrome from ever fading for a mouse user. */
    if (lastInput === 'keyboard') closeBtn.current?.focus();
    else self?.focus();
    return () => {
      document.body.style.overflow = overflow;
      // Before the focus is restored: an inert element cannot take it.
      others.forEach((el) => { el.inert = false; });
      before?.focus?.();
    };
  }, []);

  /*
   * Back closes it. An entry is pushed on open so the system back gesture -
   * the first thing anybody tries on a phone - leaves the showcase, not the
   * tank, and every other way out goes through that same entry.
   *
   * THE EFFECT RUNS ONCE. It used to depend on `onClose`, which the caller
   * passes as a fresh arrow every render, so any re-render of the tank behind
   * - a sync, another tab, a republish - ran the cleanup, which popped the
   * entry, which closed the showcase. A showcase left running on a TV was
   * killed by the first background write. The callback now lives in a ref,
   * and the cleanup only stops listening.
   */
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    // Not twice: StrictMode mounts, unmounts and mounts again in dev.
    if (!history.state?.showcase) history.pushState({ ...history.state, showcase: true }, '');
    const onPop = () => onCloseRef.current();
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const exit = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    // Pop our own entry and let the popstate listener close it. Without the
    // entry (replaced, or never pushed) there is nothing to pop.
    if (history.state?.showcase) history.back();
    else onCloseRef.current();
  }, []);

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
    const i = stops.findIndex((st) => st.id === selected);
    const next = stops[(i + dir + stops.length) % stops.length];
    if (next) setSelected(next.id);
  }, [stops, selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      wake();
      if (e.key === 'Tab' && root.current) {
        const focusable = [...root.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        )];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const inside = root.current.contains(document.activeElement);
        if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first?.focus(); }
        return;
      }
      if (e.key === 'Escape') {
        // A running tour puts the placard straight back the moment it is
        // cleared, so Esc must stop the tour too - or it can never get past
        // the placard to the exit. First Esc: back to the tank. Second: out.
        if (selected || touring) { setTouring(false); setSelected(undefined); }
        else exit();
      } else if (e.key === 'ArrowRight') { setTouring(false); step(1); }
      else if (e.key === 'ArrowLeft') { setTouring(false); step(-1); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [exit, selected, step, touring, wake]);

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
    const id = stopOf(s.resident.holding.id);
    setSelected((cur) => (cur === id ? undefined : id));
  }, [stopOf]);

  const lead = current?.lead;
  const zone = lead ? swimmers.find((s) => s.resident.holding.id === lead.holding.id)?.zone : undefined;
  const zoneWords = zone ? ZONE_WORDS[zone] : undefined;
  const href = lead && speciesHref ? speciesHref(lead) : undefined;

  return createPortal(
    <div
      ref={root}
      className={`showcase${idle ? ' is-idle' : ''}${current ? ' has-placard' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${tankName}, showcase`}
      tabIndex={-1}
      onPointerMove={wake}
      onPointerDown={() => { wake(); askToTilt(); }}
    >
      <AquariumScene
        variant="showcase"
        residents={residents}
        options={options}
        onSelect={pick}
        selectedHoldings={current?.holdings}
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

      {/* One live region that stays mounted. The placard is remounted at
          every tour stop for its entrance, and a region that is replaced
          rather than updated is one screen readers mostly stay silent on. */}
      <p className="visually-hidden" aria-live="polite">
        {current && lead
          ? `${lead.holding.rawLabel && !lead.speciesId ? lead.holding.rawLabel : lead.commonName}, ${stops.findIndex((st) => st.id === current.id) + 1} of ${stops.length}`
          : ''}
      </p>

      {stops.length === 0 && (
        <p className="showcase__empty">Nothing lives in {tankName} yet. The water is ready when they are.</p>
      )}

      {stops.length > 0 && !current && (
        <p className="showcase__hint">Tap a fish to meet it</p>
      )}

      {current && lead && (
        <aside className="placard" key={current.id}>
          <span className="placard__index data">
            {stops.findIndex((st) => st.id === current.id) + 1} / {stops.length}
          </span>
          <h3 className="placard__name">{lead.holding.rawLabel && !lead.speciesId ? lead.holding.rawLabel : lead.commonName}</h3>
          {lead.scientificName && <p className="placard__sci sci">{lead.scientificName}</p>}
          <ul className="placard__facts">
            <li><span className="data">×{current.quantity}</span> in this tank</li>
            {zoneWords && <li>{zoneWords}</li>}
            {lead.aggression && <li>{AGGRESSION_LABEL[lead.aggression]}</li>}
            {lead.adultSizeIn !== undefined && (
              <li>Grows to <span className="data">{Math.round(lead.adultSizeIn)}″</span></li>
            )}
          </ul>
          <div className="placard__actions">
            <button type="button" className="placard__btn" onClick={() => { setTouring(false); step(-1); }} aria-label="Previous fish">‹</button>
            <button type="button" className="placard__btn" onClick={() => { setTouring(false); step(1); }} aria-label="Next fish">›</button>
            {/* `replace`: the species page takes the showcase's own history
                entry, so Back from it lands on the tank, not on a dead copy. */}
            {href && <Link className="placard__link" to={href} replace>About this species</Link>}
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
