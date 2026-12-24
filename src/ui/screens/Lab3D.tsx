/**
 * #/lab/3d: the 3D exhibit tank prototype (spec 071, FR-G03 phase 0).
 *
 * A lab page, not a feature: four species from the catalog in a labelled
 * prototype tank, for the keeper to judge on a real phone before the exhibit
 * replaces the showcase (phase 1). The engine, and three.js with it, load only
 * when this page opens.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CATALOG_BY_SPECIES, type CatalogSpecies } from '@/data/catalog';
import { usePrefersReducedMotion } from '@/theme/ThemeProvider';
import { ZONE_WORDS } from '../components/showcase/swimmers';
import { PauseIcon, PlayIcon, XIcon } from '../components/Icons';
import type { AquariumHandle, CastMember } from '@/aquarium3d/AquariumEngine';
import type { QualityTier } from '@/aquarium3d/config';
import type { Zone } from '@/aquarium3d/behaviour';
import { CAST } from '@/aquarium3d/species3d';

const ZONE: Record<string, Zone> = { top: 'top', mid: 'mid', bottom: 'bottom', 'all-levels': 'all' };

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

export default function Lab3D() {
  const navigate = useNavigate();
  const location = useLocation();
  // Opened straight from a link there is no page of ours to go back to, and
  // Back would leave the app; go Home instead.
  const leave = () => (location.key === 'default' ? navigate('/') : navigate(-1));
  const reduced = usePrefersReducedMotion();
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<AquariumHandle | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'nogl' | 'error'>(() => (hasWebGL() ? 'loading' : 'nogl'));
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(reduced);
  const [picked, setPicked] = useState<string | null>(null);
  const [stats, setStats] = useState<{ fps: number; tier: QualityTier } | null>(null);
  const [quality, setQuality] = useState<QualityTier | 'auto'>('auto');

  // P6: a species is only cast if the catalog knows its adult size; the
  // tank never draws a fish at a guessed length.
  const cast = useMemo(() => {
    const members: Array<CastMember & { row: CatalogSpecies }> = [];
    for (const def of CAST) {
      const row = CATALOG_BY_SPECIES.get(def.speciesId);
      if (!row?.adultSizeIn) continue;
      members.push({ def, row, lengthIn: row.adultSizeIn, zone: ZONE[row.waterZone ?? ''] ?? 'unknown' });
    }
    return members;
  }, []);

  useEffect(() => {
    if (state === 'nogl' || !host.current) return;
    let live = true;
    let handle: AquariumHandle | null = null;
    import('@/aquarium3d/AquariumEngine')
      .then(({ createAquarium }) => createAquarium(host.current!, {
        cast,
        reducedMotion: reduced,
        quality: 'auto',
        base: import.meta.env.BASE_URL || '/',
        onSelect: (id) => setPicked(id),
        onStats: setStats,
      }))
      .then((h) => {
        if (!live) { h.dispose(); return; }
        handle = h;
        engine.current = h;
        setState('ready');
      })
      .catch((e: unknown) => {
        if (!live) return;
        setError(e instanceof Error ? e.message : String(e));
        setState('error');
      });
    return () => {
      live = false;
      handle?.dispose();
      engine.current = null;
    };
    // The engine is built once per visit; options change through the handle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { engine.current?.setPaused(paused); }, [paused]);
  useEffect(() => { engine.current?.setQuality(quality); }, [quality]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (picked) engine.current?.cycle(0);
        else leave();
      } else if (e.key === 'ArrowRight') engine.current?.cycle(1);
      else if (e.key === 'ArrowLeft') engine.current?.cycle(-1);
      else if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); setPaused((p) => !p); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, location.key]);

  const member = cast.find((m) => m.def.speciesId === picked);
  const row = member?.row;
  const credit = row?.portrait;

  return (
    <div className="lab3d showcase" role="region" aria-label="3D exhibit tank prototype">
      <div ref={host} className="lab3d__canvas" />

      <header className="showcase__top">
        <div className="showcase__title">
          <span className="showcase__eyebrow">Lab · 3D exhibit, phase 0</span>
          <h2 className="showcase__name">Exhibit tank</h2>
          <span className="showcase__caption">Prototype tank, not one of yours</span>
        </div>
        <div className="showcase__tools">
          <button type="button" className="showcase__tool" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
            {paused ? <PlayIcon size={20} weight="fill" aria-hidden="true" /> : <PauseIcon size={20} weight="fill" aria-hidden="true" />}
            <span>{paused ? 'Swim' : 'Pause'}</span>
          </button>
          <button type="button" className="showcase__tool showcase__tool--icon" onClick={leave} aria-label="Leave the exhibit">
            <XIcon size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      {state === 'loading' && <p className="showcase__hint">Filling the tank…</p>}
      {state === 'ready' && !picked && <p className="showcase__hint">Drag to look around · tap a fish to follow it</p>}
      {state === 'nogl' && (
        <p className="showcase__empty">This device can’t draw 3D (WebGL is off or unsupported), so the exhibit can’t open here.</p>
      )}
      {state === 'error' && (
        <p className="showcase__empty">The exhibit couldn’t load: {error}</p>
      )}

      <p className="visually-hidden" aria-live="polite">{row ? `Following ${row.commonName}` : ''}</p>

      {row && member && (
        <aside className="placard" key={row.speciesId}>
          <h3 className="placard__name">{row.commonName}</h3>
          {row.scientificName && <p className="placard__sci sci">{row.scientificName}</p>}
          <ul className="placard__facts">
            {ZONE_WORDS[member.zone] && <li>{ZONE_WORDS[member.zone]}</li>}
            <li>Shown at adult size, <span className="data">{Math.round(member.lengthIn)}″</span></li>
          </ul>
          {credit?.artist && (
            <p className="lab3d__credit">
              Skin from a photo by{' '}
              {credit.attributionUrl
                ? <a href={credit.attributionUrl} target="_blank" rel="noreferrer">{credit.artist}</a>
                : credit.artist}
              {credit.license ? `, ${credit.license}` : ''}
            </p>
          )}
          <div className="placard__actions">
            <button type="button" className="placard__btn" onClick={() => engine.current?.cycle(-1)} aria-label="Previous fish">‹</button>
            <button type="button" className="placard__btn" onClick={() => engine.current?.cycle(1)} aria-label="Next fish">›</button>
            <button type="button" className="placard__close" onClick={() => engine.current?.cycle(0)}>Done</button>
          </div>
        </aside>
      )}

      {stats && (
        <div className="lab3d__stats data">
          <span>{Math.round(stats.fps)} fps · {stats.tier}</span>
          <select aria-label="Render quality" value={quality} onChange={(e) => setQuality(e.target.value as QualityTier | 'auto')}>
            <option value="auto">Auto</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      )}
    </div>
  );
}
