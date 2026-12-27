export const ksh = (amount: number) => `KSh ${amount.toLocaleString("en-KE")}`;

/** "Sat, 20 Dec" in Nairobi, the same on the server and in any browser. */
export const day = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Nairobi" });
