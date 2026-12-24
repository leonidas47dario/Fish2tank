import { lazy, Suspense } from 'react';
import { Navigate, NavLink, Route, Routes, useParams } from 'react-router-dom';
import { ScrollMemory } from './ui/ScrollMemory';
import Home from './ui/screens/Home';
import Catalog from './ui/screens/Catalog';
import SpeciesDetail from './ui/screens/SpeciesDetail';
import CatchScreen from './ui/screens/CatchScreen';
import IdentifyFlow from './ui/screens/IdentifyFlow';
import Tanks from './ui/screens/Tanks';
import TankDetail from './ui/screens/TankDetail';
import Journal from './ui/screens/Journal';
import Heaven from './ui/screens/Heaven';
import HeavenDetail from './ui/screens/HeavenDetail';
import SpecimenDetail from './ui/screens/SpecimenDetail';
import Settings from './ui/screens/Settings';
import SharedTank from './ui/screens/SharedTank';
import AuthGate from './ui/components/AuthGate';
// Spec 071: the 3D lab carries three.js, so it loads only when opened.
const Lab3D = lazy(() => import('./ui/screens/Lab3D'));
import AutoMediaSync from './ui/components/AutoMediaSync';
import AutoRepublish from './ui/components/AutoRepublish';
import ProfileButton from './ui/components/ProfileButton';
import { OceanBackdrop } from './ui/components/ocean/OceanBackdrop';
import {
  CameraIcon, DropIcon, HouseIcon, NotePencilIcon, SquaresFourIcon,
} from './ui/components/Icons';

/**
 * PRD 3.2 navigation model. Catch is the central action.
 *
 * The glyphs used to be typed characters - `⌂ ◈ ◉ ▤ ✎` - which render at a
 * different weight and baseline in every system font, and which two of the
 * five platforms have no glyph for at all. One icon family, one weight.
 */
const DESTINATIONS = [
  { to: '/', Icon: HouseIcon, label: 'Home', end: true },
  { to: '/catalog', Icon: SquaresFourIcon, label: 'Catalog', end: false },
  { to: '/encounter', Icon: CameraIcon, label: 'Encounters', end: false },
  { to: '/tanks', Icon: DropIcon, label: 'Tanks', end: false },
  { to: '/journal', Icon: NotePencilIcon, label: 'Journal', end: false },
];

/**
 * One public route, and everything else.
 *
 * Spec 015 FR-S02. `/share/:token` is the only thing in this app that renders
 * without an account, and it sits out here rather than inside `AuthGate`
 * because the whole point of a shared tank is that a stranger can open it.
 *
 * The split is deliberately at the top and deliberately narrow: one path, one
 * screen, and that screen reaches no database. Anything else added here would
 * be public too, so the default place for a new route is inside `GatedApp`.
 */
/** Spec 070: an old /catch/:id/identify link lands on the same step under /encounter. */
function LegacyIdentify() {
  const { specimenId } = useParams();
  return <Navigate to={`/encounter/${specimenId ?? ''}/identify`} replace />;
}

export default function App() {
  return (
    <>
      {/* Spec 069. Behind everything, the public page included: a guest
          arriving at a shared tank should arrive underwater too. */}
      <OceanBackdrop />
      <Routes>
        <Route path="/share/:token" element={<SharedTank />} />
        <Route path="/*" element={<GatedApp />} />
      </Routes>
    </>
  );
}

function GatedApp() {
  return (
    // Spec 010 FR-A09: nothing below this renders without an account. The gate
    // tests for a cached identity, not a network, so a device that has signed
    // in once keeps working in a fish shop with no signal.
    <AuthGate>
      <ScrollMemory />
      {/* Spec 014: photos sync without being asked. Renders nothing; it is
          here so the effects live and die with the app shell. */}
      <AutoMediaSync />
      {/* Spec 015: a shared tank keeps itself current. Inside the gate, since
          only an owner has anything to republish. */}
      <AutoRepublish />
      {/* FR-A10: the one control that used to be seven cards down Settings. */}
      <ProfileButton />
      <main className="app">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/catalog" element={<Catalog />} />
          {/* /collection kept as a redirect: it was the nav item for three
              releases and may be bookmarked or linked from a story. */}
          <Route path="/collection" element={<Navigate to="/catalog" replace />} />
          <Route path="/species/:id" element={<SpeciesDetail />} />
          {/* Spec 070: "Catch" became "Encounter", because a sighting unlocks a
              species rather than taking a fish (FR-R01). /catch stays as a
              redirect for installed apps, bookmarks and old story links. */}
          <Route path="/encounter" element={<CatchScreen />} />
          {/* The guided identify + reveal step, entered straight from a capture. */}
          <Route path="/encounter/:specimenId/identify" element={<IdentifyFlow />} />
          <Route path="/catch" element={<Navigate to="/encounter" replace />} />
          <Route path="/catch/:specimenId/identify" element={<LegacyIdentify />} />
          <Route path="/tanks" element={<Tanks />} />
          {/* A single tank, in the viewer mode you can hand to a guest. */}
          <Route path="/tanks/:id" element={<TankDetail />} />
          <Route path="/journal" element={<Journal />} />
          {/* Spec 046. Its OWN route, never an entry in the tank list: a place
              you go to, which is what the ask was for. */}
          <Route path="/heaven" element={<Heaven />} />
          <Route path="/heaven/:id" element={<HeavenDetail />} />
          <Route path="/specimen/:id" element={<SpecimenDetail />} />
          <Route path="/settings" element={<Settings />} />
          {/* Spec 071 (FR-G03 phase 0): the 3D exhibit prototype. */}
          <Route path="/lab/3d" element={<Suspense fallback={null}><Lab3D /></Suspense>} />
        </Routes>
      </main>

      <nav className="nav" aria-label="Main">
        {DESTINATIONS.map(({ to, Icon, label, end }) => (
          <NavLink key={to} to={to} end={end} className={to === '/encounter' ? 'nav__encounter' : undefined}>
            {({ isActive }) => (
              <>
                <span className="nav__glyph">
                  {/* Filled when you are on it. The weight change carries the
                      current-page state as well as the colour does, which the
                      colour alone would not in greyscale (NFR-06). */}
                  <Icon size={22} weight={isActive || to === '/encounter' ? 'fill' : 'regular'} aria-hidden="true" />
                </span>
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </AuthGate>
  );
}
