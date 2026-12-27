import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GuestBooth } from "@/components/guest-booth";
import { boothByCode } from "@/lib/booths";
import { guestView, requestFee } from "@/lib/guest";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const booth = await boothByCode((await params).code);
  return { title: booth ? `Request a song from ${booth.djName}` : "Mooziki" };
}

export default async function GuestPage({ params }: Props) {
  const booth = await boothByCode((await params).code);
  if (!booth) notFound();
  return (
    <GuestBooth
      code={booth.code}
      djName={booth.djName}
      fee={requestFee()}
      initial={await guestView(booth)}
    />
  );
}
