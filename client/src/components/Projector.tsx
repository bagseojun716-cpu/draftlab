/** The plate a brawler is projected from: rings lying on the floor and the light that rises from them. */
export function Projector() {
  return (
    <span className="projector" aria-hidden>
      <span className="projector-beam" />
      <svg viewBox="0 0 400 120">
        <ellipse className="p1" cx="200" cy="60" rx="192" ry="54" pathLength="180" />
        <ellipse className="p2" cx="200" cy="60" rx="150" ry="41" pathLength="100" />
        <ellipse className="p3" cx="200" cy="60" rx="104" ry="28" pathLength="100" />
      </svg>
    </span>
  );
}
