import { Music } from "lucide-react";

/** Album art, already sized by Apple's servers, or a plain stand-in. */
export function Art({ url, className = "size-14" }: { url: string | null; className?: string }) {
  if (!url)
    return (
      <span className={`${className} grid shrink-0 place-items-center rounded-lg bg-velvet text-lilac`}>
        <Music aria-hidden className="size-6" />
      </span>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" loading="lazy" className={`${className} shrink-0 rounded-lg bg-velvet object-cover`} />;
}
