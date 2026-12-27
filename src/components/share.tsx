"use client";

import { useState } from "react";
import { Sheet } from "./sheet";

export function Qr({ svg, className = "" }: { svg: string; className?: string }) {
  return (
    <div
      role="img"
      aria-label="QR code that opens the request page"
      className={`overflow-hidden rounded-2xl bg-white [&_svg]:block [&_svg]:h-auto [&_svg]:w-full ${className}`}
      // Drawn on our server from the booth's own address.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/** Opens the phone's share menu where there is one, otherwise copies. */
function ShareButton({
  label,
  title,
  url,
  className = "btn-quiet",
}: {
  label: string;
  title: string;
  url: () => string;
  className?: string;
}) {
  const [note, setNote] = useState("");
  async function share() {
    setNote("");
    const link = url();
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url: link });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setNote("Link copied");
    } catch {
      setNote(link);
    }
  }
  return (
    <div>
      <button className={`btn w-full ${className}`} onClick={share}>
        {label}
      </button>
      <p role="status" className="mt-2 text-center text-turquoise empty:hidden wrap-anywhere">
        {note}
      </p>
    </div>
  );
}

export function PrivateLink() {
  return (
    <section aria-labelledby="private" className="rounded-2xl bg-velvet p-5">
      <h2 id="private" className="text-xl font-bold">
        Save your private link
      </h2>
      <p className="mt-2 mb-4 text-lg">
        It&rsquo;s the only way back into this booth, on any device. Anyone who has it can run your
        queue, so send it only to yourself.
      </p>
      <ShareButton
        label="Send myself the link"
        title="My Mooziki booth (private)"
        url={() => window.location.href}
        className="btn-go"
      />
    </section>
  );
}

export function ShareSheet({
  code,
  guestLink,
  qr,
  onClose,
}: {
  code: string;
  guestLink: string;
  qr: string;
  onClose: () => void;
}) {
  return (
    <Sheet label="Booth code and links" onClose={onClose}>
      <h2 className="text-2xl font-bold">Scan to request a song</h2>
      <Qr svg={qr} className="mx-auto mt-4 max-w-80" />
      <p className="my-4 text-center text-lg">
        {new URL(guestLink).host}, code{" "}
        <strong className="font-sign text-2xl font-normal text-marigold">{code}</strong>
      </p>
      <div className="grid grid-cols-2 gap-3">
        <ShareButton label="Share with guests" title="Request a song" url={() => guestLink} />
        <button className="btn btn-quiet" onClick={() => window.print()}>
          Print a poster
        </button>
      </div>
      <div className="mt-5">
        <PrivateLink />
      </div>
      <button className="btn mt-3 w-full" onClick={onClose}>
        Back to requests
      </button>
    </Sheet>
  );
}
