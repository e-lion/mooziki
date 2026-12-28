/** The Muziki coin: 24 by 24 pixels, so keep its size a multiple of 24 or the pixels turn uneven. */
export function Coin({ size = 24, className = "" }: { size?: 24 | 48 | 72 | 96; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/coin.png" alt="" width={size} height={size} className={`shrink-0 [image-rendering:pixelated] ${className}`} />;
}
