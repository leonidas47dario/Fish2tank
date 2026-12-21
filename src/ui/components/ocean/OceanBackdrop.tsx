/**
 * The water behind every screen - spec 069, NFR-G01.
 *
 * Light shafts from the surface, slow caustics and drifting marine snow,
 * painted once on a fixed layer behind the app. Decoration only: hidden from
 * assistive tech, never interactive, and still under reduced motion (FR-R04)
 * via the blanket rule in tokens.css. The light territories turn it down or
 * off with one token rather than a second component.
 */
export function OceanBackdrop() {
  return (
    <div className="ocean" aria-hidden="true">
      <div className="ocean__rays" />
      <div className="ocean__caustic" />
      <div className="ocean__snow" />
      <div className="ocean__snow ocean__snow--near" />
    </div>
  );
}
