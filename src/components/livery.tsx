/** The painted side stripes of a matatu. Runs edge to edge under a sign. */
export function Livery({ className = "" }: { className?: string }) {
  const stripe = (y: number) => `M-10 ${y} H150 L186 ${y - 28} H1610`;
  return (
    <svg
      aria-hidden
      viewBox="0 0 1600 64"
      preserveAspectRatio="xMinYMid slice"
      className={`block h-16 w-full ${className}`}
      fill="none"
      strokeWidth="9"
    >
      <path d={stripe(36)} className="stroke-marigold" />
      <path d={stripe(47)} className="stroke-coral" />
      <path d={stripe(58)} className="stroke-turquoise" />
    </svg>
  );
}
