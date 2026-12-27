import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Payouts } from "@/components/payouts";
import { isOwner, openWithdrawals, sentWithdrawals } from "@/lib/earnings";

export const metadata: Metadata = {
  title: "Pay DJs on Mooziki",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PayoutsPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!isOwner(key)) notFound();
  const [open, sent] = await Promise.all([openWithdrawals(), sentWithdrawals()]);
  return <Payouts ownerKey={key} open={open} sent={sent} />;
}
