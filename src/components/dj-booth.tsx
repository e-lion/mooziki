"use client";

import { QrCode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { moveSong, setBoothOpen, undoMove, withdraw } from "@/lib/act";
import { useLive } from "@/hooks/use-live";
import { store } from "@/hooks/use-stored";
import type { BoothView, Move, QueueRow } from "@/lib/types";
import { Art } from "./art";
import { EarningsSheet } from "./earnings";
import { PrivateLink, Qr, ShareSheet } from "./share";

type List = "waiting" | "queued" | "done";
type Target = "queued" | "played" | "skipped";
interface Toast {
  text: string;
  move?: Move;
}

const NAMES: Record<List, string> = { waiting: "Requests", queued: "Up next", done: "Done" };
const DID: Record<Target, string> = { queued: "added to the queue", played: "marked played", skipped: "skipped" };

export function DjBooth({
  boothKey,
  code,
  djName,
  guestLink,
  qr,
  initial,
}: {
  boothKey: string;
  code: string;
  djName: string;
  guestLink: string;
  qr: string;
  initial: BoothView;
}) {
  const { data, offline, act } = useLive<BoothView>("/api/booth", initial, boothKey);
  const [list, setList] = useState<List>("waiting");
  const [sharing, setSharing] = useState(false);
  const [counting, setCounting] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  useAwake();

  useEffect(() => {
    store("mooziki_booth", JSON.stringify({ key: boothKey, djName }));
  }, [boothKey, djName]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  const lists: Record<List, QueueRow[]> = {
    waiting: data.rows.filter((r) => r.status === "waiting"),
    queued: data.rows.filter((r) => r.status === "queued"),
    done: data.rows.filter((r) => r.status === "played" || r.status === "skipped"),
  };
  const waiting = lists.waiting.length;

  useEffect(() => {
    document.title = waiting ? `(${waiting}) ${djName}` : djName;
    // Runs on each update because Next sets its own title after the page loads.
  }, [waiting, djName, data]);

  async function move(row: QueueRow, to: Target) {
    const from = row.status as Move["from"];
    const result = await act(
      (now) => ({ ...now, rows: now.rows.map((r) => (r === row || (r.trackId === row.trackId && r.status === from) ? { ...r, status: to } : r)) }),
      () => moveSong(boothKey, row.trackId, from, to),
    );
    if (!result?.ok) setToast({ text: result?.error ?? "That didn't save. Check your connection and try again." });
    else setToast({ text: `${row.title} ${DID[to]}`, move: result.data.ids.length ? result.data : undefined });
  }

  async function undo(last: Move) {
    setToast(null);
    const result = await act(null, () => undoMove(boothKey, last));
    if (!result?.ok) setToast({ text: result?.error ?? "Couldn't undo that. Check your connection." });
  }

  async function toggleOpen() {
    const open = !data.open;
    const result = await act((now) => ({ ...now, open }), () => setBoothOpen(boothKey, open));
    if (!result?.ok) setToast({ text: result?.error ?? "That didn't save. Check your connection and try again." });
  }

  return (
    <>
      <main className="min-h-dvh pb-40 lg:pb-24 print:hidden">
        <header className="border-b-4 border-marigold bg-night">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-4">
            <h1 className={`min-w-0 flex-1 basis-60 font-sign leading-none text-marigold wrap-anywhere ${djName.length > 16 ? "text-xl" : "text-3xl"}`}>
              {djName}
            </h1>
            <div className="flex w-full gap-2 sm:w-auto sm:gap-3">
              <button className="btn btn-quiet min-w-0 flex-1 px-3 sm:flex-none sm:px-5" onClick={toggleOpen}>
                {data.open ? "Pause requests" : "Resume requests"}
              </button>
              <button className="btn btn-quiet min-w-0 flex-1 px-3 sm:flex-none sm:px-5" onClick={() => setSharing(true)}>
                <QrCode aria-hidden className="hidden size-6 shrink-0 sm:block" /> Show code
              </button>
              {/* No amount here: the crowd can often see this screen. */}
              <button className="btn btn-quiet min-w-0 flex-1 px-3 sm:flex-none sm:px-5" onClick={() => setCounting(true)}>
                Earnings
              </button>
            </div>
          </div>
        </header>

        {!data.open && (
          <p role="status" className="bg-coral px-4 py-2 text-center font-bold text-night">
            Requests are paused. Guests can&rsquo;t send songs.
          </p>
        )}
        {offline && (
          <p role="status" className="bg-turquoise px-4 py-2 text-center font-bold text-night">
            No connection. New requests will show when it&rsquo;s back.
          </p>
        )}

        {data.rows.length === 0 ? (
          <FirstRun code={code} guestLink={guestLink} qr={qr} />
        ) : (
          <div className="mx-auto grid max-w-7xl gap-8 px-4 pt-5 lg:grid-cols-[1.3fr_1.3fr_1fr]">
            {(Object.keys(NAMES) as List[]).map((name) => (
              <section key={name} aria-labelledby={`list-${name}`} className={list === name ? "" : "hidden lg:block"}>
                <h2 id={`list-${name}`} className="text-2xl font-bold">
                  {NAMES[name]} {name !== "done" && <span className="text-lilac">{lists[name].length}</span>}
                </h2>
                {lists[name].length === 0 ? (
                  <p className="mt-3 text-lg text-lilac">
                    {name === "waiting" && "All caught up. New requests land here."}
                    {name === "queued" && "Songs you add to the queue wait here until you play them."}
                    {name === "done" && "Songs you play or skip end up here."}
                  </p>
                ) : (
                  <ul className="mt-3 grid gap-3">
                    {lists[name].map((row) => (
                      <Row key={`${row.trackId}-${row.status}`} row={row} onMove={move} />
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}
      </main>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 print:hidden">
        <div role="status" className="mx-auto max-w-xl px-3 pb-3">
          {toast && (
            <div className="pointer-events-auto flex min-h-14 items-center justify-between gap-3 rounded-xl bg-cream pl-4 text-night">
              <p className="line-clamp-2 py-2 leading-snug">{toast.text}</p>
              {toast.move ? (
                <button className="btn shrink-0 underline" onClick={() => undo(toast.move!)}>
                  Undo
                </button>
              ) : (
                <button className="btn shrink-0 underline" onClick={() => setToast(null)}>
                  Close
                </button>
              )}
            </div>
          )}
        </div>
        {data.rows.length > 0 && (
          <nav aria-label="Lists" className="pointer-events-auto grid grid-cols-3 bg-night pb-[env(safe-area-inset-bottom)] lg:hidden">
            {(Object.keys(NAMES) as List[]).map((name) => (
              <button
                key={name}
                aria-current={list === name ? "true" : undefined}
                className="min-h-16 border-t-4 border-transparent font-bold text-lilac aria-[current]:border-marigold aria-[current]:text-marigold"
                onClick={() => {
                  setList(name);
                  window.scrollTo({ top: 0 });
                }}
              >
                {NAMES[name]} {name !== "done" && lists[name].length > 0 && lists[name].length}
              </button>
            ))}
          </nav>
        )}
      </div>

      {sharing && <ShareSheet code={code} guestLink={guestLink} qr={qr} onClose={() => setSharing(false)} />}
      {counting && (
        <EarningsSheet
          earned={data.earned}
          onWithdraw={(phone) => act(null, () => withdraw(boothKey, phone))}
          onClose={() => setCounting(false)}
        />
      )}

      {/* Only the poster prints. */}
      <div className="hidden text-center text-black print:block">
        <p className="font-sign text-5xl">{djName}</p>
        <p className="mt-4 text-3xl font-bold">Scan to request a song</p>
        <Qr svg={qr} className="mx-auto my-8 w-[14cm]" />
        <p className="text-2xl">
          Or go to {new URL(guestLink).host} and enter <strong>{code}</strong>
        </p>
      </div>
    </>
  );
}

function Row({ row, onMove }: { row: QueueRow; onMove: (row: QueueRow, to: Target) => void }) {
  const done = row.status === "played" || row.status === "skipped";
  return (
    <li className={done ? "flex items-center gap-3" : "rounded-2xl bg-night p-4"}>
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <Art url={row.artUrl} className={done ? "size-12" : "size-18"} />
        <div className="min-w-0 flex-1">
          <h3 className={`line-clamp-2 font-bold leading-tight ${done ? "" : "text-xl"}`}>{row.title}</h3>
          <p className="truncate text-lilac">{row.artist}</p>
        </div>
        {done ? (
          <p className="text-lilac">{row.status === "played" ? "Played" : "Skipped"}</p>
        ) : (
          row.people > 1 && (
            <p className="text-center leading-tight text-turquoise">
              <span className="block text-2xl font-bold">{row.people}</span> people
            </p>
          )
        )}
      </div>
      {!done && (
        <div className="mt-4 grid grid-cols-[1fr_1.7fr] gap-3">
          <button className="btn btn-quiet" aria-label={`Skip ${row.title}`} onClick={() => onMove(row, "skipped")}>
            Skip
          </button>
          {row.status === "waiting" ? (
            <button className="btn btn-go" aria-label={`Add to queue: ${row.title}`} onClick={() => onMove(row, "queued")}>
              Add to queue
            </button>
          ) : (
            <button className="btn btn-go" aria-label={`Mark played: ${row.title}`} onClick={() => onMove(row, "played")}>
              Mark played
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function FirstRun({ code, guestLink, qr }: { code: string; guestLink: string; qr: string }) {
  return (
    <div className="mx-auto grid max-w-5xl items-start gap-10 px-4 py-8 md:grid-cols-2">
      <section aria-labelledby="scan">
        <h2 id="scan" className="text-2xl font-bold">
          Let the crowd scan this
        </h2>
        <p className="mt-1 text-lg text-lilac">Requests show up here as they come in.</p>
        <Qr svg={qr} className="mt-5 max-w-sm" />
        <p className="mt-4 text-lg">
          Or they go to {new URL(guestLink).host} and enter{" "}
          <strong className="font-sign text-2xl font-normal text-marigold">{code}</strong>
        </p>
        <button className="btn btn-quiet mt-4" onClick={() => window.print()}>
          Print a poster
        </button>
      </section>
      <PrivateLink />
    </div>
  );
}

/** Keeps the booth's screen on. Browsers drop the lock when the page is hidden. */
function useAwake() {
  const lock = useRef<WakeLockSentinel | null>(null);
  useEffect(() => {
    let gone = false;
    const hold = async () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      try {
        const held = await navigator.wakeLock.request("screen");
        if (gone) await held.release();
        else lock.current = held;
      } catch {
        // Refused on low battery; the booth works without it.
      }
    };
    void hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", hold);
      void lock.current?.release().catch(() => {});
    };
  }, []);
}
