export type Status = "waiting" | "queued" | "played" | "skipped";

export interface Song {
  trackId: number;
  title: string;
  artist: string;
  artUrl: string | null;
}

export interface GuestRequest extends Song {
  id: string;
  status: Status | "paying" | "expired";
  /** Null when there's nothing to say: free, or paid and with the DJ. */
  payment: "pending" | "failed" | "unconfirmed" | "refunding" | "refunded" | "delayed" | null;
  receipt: string | null;
}

export interface GuestView {
  open: boolean;
  /** What a request costs here in KSh. 0 is free. */
  price: number;
  /** Who to ask about a payment that went wrong. */
  contact: string | null;
  requests: GuestRequest[];
}

export interface QueueRow extends Song {
  status: Status;
  people: number;
}

export interface BoothView {
  open: boolean;
  rows: QueueRow[];
  /** Paid requests played in this booth, ever. A record, not a balance. */
  earned: { requests: number; amount: number };
}

/** What a move changed, so it can be undone. */
export interface Move {
  ids: string[];
  from: "waiting" | "queued";
}

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };
