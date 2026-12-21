/**
 * The aquarium window - spec 069, FR-G02.
 *
 * The top of a tank screen used to be a back button, the name in body type and
 * a line of mono. It is now the tank itself, live: the residents swimming
 * through their own water column, with the name and the headline numbers laid
 * over the glass and the one door into showcase mode.
 *
 * Owner and guest get the same window, because it is drawn from the same props
 * the shared viewer already receives.
 */
import { useState, type ReactNode } from 'react';
import { AquariumScene } from './AquariumScene';
import { Showcase, type ShowcaseProps } from './Showcase';
import type { ViewerResident } from '../tank/TankViewer';
import type { TankStats } from '@/domain/tank-stats';
import { PlayIcon } from '../Icons';

/* Fewer swimmers than the showcase: the window is a preview, and a phone is
   also rendering the dashboard underneath it. */
const WINDOW_OPTIONS = { perHolding: 2, max: 16 };

export function AquariumWindow({
  tankName, residents, stats, eyebrow, meta, speciesHref, leading, startShowing = false, onShowcaseClosed,
}: {
  tankName: string;
  residents: ViewerResident[];
  stats: TankStats;
  /** A line above the name: "A tank shared with you". */
  eyebrow?: ReactNode;
  /** The volume line under the name. */
  meta?: ReactNode;
  speciesHref?: ShowcaseProps['speciesHref'];
  /** Something to sit in the window's top-left corner: the way back. */
  leading?: ReactNode;
  /** Open straight into the showcase: the one-tap door on the tank list. */
  startShowing?: boolean;
  onShowcaseClosed?: () => void;
}) {
  const [showing, setShowing] = useState(startShowing);
  const caption = `${stats.fish} fish · ${stats.species} species`;
  /* Several tanks are named after their volume ("75G"); printing both under
     each other says the same thing twice. Same rule as the tank list. */
  const showMeta = meta !== undefined
    && !(typeof meta === 'string' && meta.trim().toLowerCase() === tankName.trim().toLowerCase());

  return (
    <section className="aqwindow">
      <AquariumScene
        variant="window"
        residents={residents}
        options={WINDOW_OPTIONS}
        label={`${tankName}, live view`}
      >
        <div className="aqwindow__hud">
          {leading && <div className="aqwindow__lead">{leading}</div>}
          <div className="aqwindow__title">
            {eyebrow && <span className="aqwindow__eyebrow">{eyebrow}</span>}
            <h1 className="aqwindow__name">{tankName}</h1>
            {showMeta && <p className="aqwindow__meta data">{meta}</p>}
          </div>
          <div className="aqwindow__foot">
            <span className="aqwindow__chips">
              <span className="hudchip"><b className="data">{stats.fish}</b> fish</span>
              <span className="hudchip"><b className="data">{stats.species}</b> species</span>
            </span>
            <button type="button" className="aqwindow__go" onClick={() => setShowing(true)}>
              <PlayIcon size={18} weight="fill" aria-hidden="true" />
              Showcase
            </button>
          </div>
        </div>
      </AquariumScene>

      {showing && (
        <Showcase
          tankName={tankName}
          residents={residents}
          caption={caption}
          speciesHref={speciesHref}
          onClose={() => { setShowing(false); onShowcaseClosed?.(); }}
        />
      )}
    </section>
  );
}
