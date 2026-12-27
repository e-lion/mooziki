import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { DjBooth } from "@/components/dj-booth";
import { boothByKey, boothView } from "@/lib/booths";

export const metadata: Metadata = {
  title: "Your booth on Mooziki",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function BoothPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const booth = await boothByKey(key);
  if (!booth) notFound();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const protocol = h.get("x-forwarded-proto") ?? "http";
  const guestLink = `${protocol}://${host}/r/${booth.code}`;
  const qr = await QRCode.toString(guestLink, {
    type: "svg",
    margin: 4,
    color: { dark: "#1d0722", light: "#ffffff" },
  });

  return (
    <DjBooth
      boothKey={key}
      code={booth.code}
      djName={booth.djName}
      guestLink={guestLink}
      qr={qr}
      initial={await boothView(booth)}
    />
  );
}
