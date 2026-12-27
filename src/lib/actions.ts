import "server-only";
import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import * as booths from "@/lib/booths";
import * as earnings from "@/lib/earnings";
import { GUEST_COOKIE, guestId, requestFee } from "@/lib/guest";
import { payToRequest, takesPayments } from "@/lib/payments";
import type { Move, Result, Song } from "@/lib/types";

const notOwner = { ok: false as const, error: "This payouts link doesn't work any more." };
const noBooth = { ok: false as const, error: "This booth link doesn't work any more." };

export async function openBooth(djName: string) {
  return booths.createBooth(djName);
}

export async function findBooth(code: string): Promise<Result<string>> {
  if (!booths.cleanCode(String(code))) return { ok: false, error: "Enter the code from the DJ's screen." };
  const booth = await booths.boothByCode(String(code));
  return booth
    ? { ok: true, data: booth.code }
    : { ok: false, error: "No booth has that code. Check the DJ's screen and try again." };
}

/** `pay.price` is what the page showed. It's only checked, so nobody pays more than they saw. */
export async function requestSong(
  code: string,
  song: Song,
  pay?: { phone: string; price: number },
): Promise<Result> {
  const booth = await booths.boothByCode(String(code));
  if (!booth) return { ok: false, error: "This booth no longer exists." };

  const fee = requestFee();
  const charge = takesPayments(booth.code) && fee > 0;
  if (charge && pay?.price !== fee)
    return { ok: false, error: `A request here costs KSh ${fee}. Reload this page to pay.` };

  let guest = await guestId();
  if (!guest) {
    guest = randomUUID();
    (await cookies()).set(GUEST_COOKIE, guest, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
  }
  if (charge) {
    // Vercel sets this header itself, so it can't be made up.
    const address = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || null;
    return payToRequest(booth.id, guest, song, pay!.phone, fee, address);
  }
  const added = await booths.addRequest(booth.id, guest, song, fee);
  return added.ok ? { ok: true, data: null } : added;
}

export async function moveSong(
  key: string,
  trackId: number,
  from: Move["from"],
  to: "queued" | "played" | "skipped",
): Promise<Result<Move>> {
  const booth = await booths.boothByKey(key);
  return booth ? booths.moveTrack(booth.id, trackId, from, to) : noBooth;
}

export async function undoMove(key: string, move: Move): Promise<Result> {
  const booth = await booths.boothByKey(key);
  return booth ? booths.undoMove(booth.id, move) : noBooth;
}

export async function setBoothOpen(key: string, open: boolean): Promise<Result> {
  const booth = await booths.boothByKey(key);
  if (!booth) return noBooth;
  await booths.setOpen(booth.id, open === true);
  return { ok: true, data: null };
}

/** `phone` is only needed until the booth has a number saved. */
export async function withdraw(key: string, phone: string | null): Promise<Result<number>> {
  const booth = await booths.boothByKey(key);
  return booth ? earnings.withdraw(booth.id, phone) : noBooth;
}

export async function markSent(ownerKey: string, id: string, receipt: string): Promise<Result> {
  return earnings.isOwner(ownerKey) ? earnings.markSent(id, receipt) : notOwner;
}

export async function turnDown(ownerKey: string, id: string): Promise<Result> {
  return earnings.isOwner(ownerKey) ? earnings.turnDown(id) : notOwner;
}

export async function changeNumber(ownerKey: string, id: string, phone: string): Promise<Result> {
  return earnings.isOwner(ownerKey) ? earnings.changeNumber(id, phone) : notOwner;
}
