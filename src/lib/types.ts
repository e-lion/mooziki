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
  earned: Earnings;
}

/** The DJ's half of the money from songs they played, in KSh. */
export interface Earnings {
  /** Paid requests played, and the DJ's half of them, ever. */
  requests: number;
  amount: number;
  /** Can be withdrawn now. */
  ready: number;
  /** Will be ready within a day. */
  soon: number;
  /** Where withdrawals go, partly hidden. Null until the first one. */
  phone: string | null;
  /** Newest first. */
  withdrawals: Withdrawal[];
  /** Who to ask about money. */
  contact: string | null;
}

export interface Withdrawal {
  id: string;
  amount: number;
  state: "requested" | "sent" | "turned_down";
  /** The M-Pesa code, once sent. */
  receipt: string | null;
  /** When it was asked for, or settled if it has been. */
  at: string;
}

/** What the owner needs to send one. */
export interface OpenWithdrawal {
  id: string;
  djName: string;
  code: string;
  amount: number;
  phone: string;
  at: string;
  /** Paid songs this booth has played, and what it was sent before. */
  songs: number;
  sentBefore: number;
}

/** What a move changed, so it can be undone. */
export interface Move {
  ids: string[];
  from: "waiting" | "queued";
}

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** In KSh. */
export const MIN_WITHDRAWAL = 100;
