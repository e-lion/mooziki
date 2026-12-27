import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import * as booths from "@/lib/booths";
import { GUEST_COOKIE, guestId, requestFee } from "@/lib/guest";
import type { Move, Result, Song } from "@/lib/types";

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

export async function requestSong(code: string, song: Song): Promise<Result> {
  const booth = await booths.boothByCode(String(code));
  if (!booth) return { ok: false, error: "This booth no longer exists." };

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
  return booths.addRequest(booth.id, guest, song, requestFee());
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
