import "server-only";
import { cookies } from "next/headers";

export const GUEST_COOKIE = "mooziki_guest";

/** The random id this phone was given with its first request, if any. */
export async function guestId() {
  const value = (await cookies()).get(GUEST_COOKIE)?.value;
  return value && /^[0-9a-f-]{36}$/.test(value) ? value : null;
}

export function requestFee() {
  const fee = Number.parseInt(process.env.NEXT_PUBLIC_BASE_FEE ?? "", 10);
  return Number.isFinite(fee) && fee >= 0 ? fee : 99;
}
