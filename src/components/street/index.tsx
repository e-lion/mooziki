import css from "./street.module.css";

/** A matatu with a DJ on its roof, collecting coins along a road painted like its own stripes. */
export function Street({ className = "" }: { className?: string }) {
  return (
    <div className={`${css.street} ${className}`}>
      <div aria-hidden>
        <div className={`${css.strip} ${css.skyline}`} />
        <div className={`${css.strip} ${css.trees}`} />
        <div className={`${css.strip} ${css.road}`} />
      </div>
      <div aria-hidden className={css.lane}>
        {[css.notes, css.coins, css.bus, css.pop].map((sprite) => (
          <div key={sprite} className={`${css.frame} ${sprite}`}>
            <div />
          </div>
        ))}
      </div>
      {/* Movement that never ends needs an off switch. A checkbox does it without any script. */}
      <label className={css.pause}>
        <input type="checkbox" className="sr-only" aria-label="Pause the animation" />
        <svg aria-hidden viewBox="0 0 8 8" className="size-4" fill="currentColor" shapeRendering="crispEdges">
          <path d="M1 0h2v8H1zM5 0h2v8H5z" />
          <path d="M1 0h2v1h2v1h1v1h1v2H6v1H5v1H3v1H1z" />
        </svg>
      </label>
    </div>
  );
}
