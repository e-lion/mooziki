export type Status = "waiting" | "queued" | "played" | "skipped";

export interface Song {
  trackId: number;
  title: string;
  artist: string;
  artUrl: string | null;
}

export interface GuestRequest extends Song {
  id: string;
  status: Status;
}

export interface GuestView {
  open: boolean;
  requests: GuestRequest[];
}

export interface QueueRow extends Song {
  status: Status;
  people: number;
}

export interface BoothView {
  open: boolean;
  rows: QueueRow[];
}

/** What a move changed, so it can be undone. */
export interface Move {
  ids: string[];
  from: "waiting" | "queued";
}

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };
