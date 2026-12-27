"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { requestSong } from "@/lib/act";
import { useLive } from "@/hooks/use-live";
import { store, useStored } from "@/hooks/use-stored";
import type { GuestRequest, GuestView, Song, Status } from "@/lib/types";
import { Art } from "./art";
import { Livery } from "./livery";
import { Sheet } from "./sheet";

const PAYMENT: Record<NonNullable<GuestRequest["payment"]>, string> = {
  pending: "Enter your PIN on your phone",
  failed: "Not paid",
  unconfirmed: "Payment not confirmed",
  refunding: "Refund on its way",
  refunded: "Refunded",
  delayed: "Refund delayed",
};

const STATUS: Record<Status, string> = {
  waiting: "Sent to the DJ",
  queued: "Up next",
  played: "Played",
  skipped: "Not this time",
};

export function GuestBooth({
  code,
  djName,
  fee,
  initial,
}: {
  code: string;
  djName: string;
  fee: number;
  initial: GuestView;
}) {
  const { data, offline, act } = useLive<GuestView>(`/api/guest/${code}`, initial);
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<Song | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const search = useSongSearch(term);
  // Remembered from last time, until they type another.
  const saved = useStored("mooziki_phone");
  const [typed, setTyped] = useState<string | null>(null);
  const phone = typed ?? saved ?? "";
  const { price } = data;
  const input = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLDivElement>(null);

  const active = new Set(
    data.requests
      .filter((r) => r.status === "waiting" || r.status === "queued" || r.payment === "pending")
      .map((r) => r.trackId),
  );

  function pick(song: Song) {
    setError("");
    setPicked(song);
  }

  async function send(song: Song) {
    setSending(true);
    setError("");
    const result = await act(null, () => requestSong(code, song, price ? { phone, price } : undefined));
    setSending(false);
    if (!result?.ok) {
      setError(
        result?.error ??
          (price
            ? "We lost the connection. If a prompt reaches your phone, it's safe to enter your PIN."
            : "That didn't send. Check your connection and try again."),
      );
      return;
    }
    if (price) store("mooziki_phone", phone);
    setPicked(null);
    setTerm("");
    setAnnouncement(
      price ? `Enter your M-Pesa PIN on your phone to send ${song.title}` : `${song.title} sent to ${djName}`,
    );
    window.scrollTo({ top: 0 });
  }

  return (
    <main className="pb-16">
      <header className="pt-8">
        <h1 className="mx-auto max-w-xl px-5">
          <span className={`sign block ${djName.length > 16 ? "text-3xl" : "text-5xl"}`}>{djName}</span>
          <span className="mt-4 block text-lg">
            {data.open ? "is taking requests" : "has paused requests"}
          </span>
        </h1>
        <Livery className="mt-1" />
      </header>

      <div ref={content} className="mx-auto min-h-dvh max-w-xl">
        {data.open ? (
          <div className="sticky top-0 z-10 bg-plum px-5 py-3">
            <form
              role="search"
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                input.current?.blur();
              }}
            >
              <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-6 -translate-y-1/2 text-marigold" />
              <input
                ref={input}
                className="field px-13"
                aria-label="Search for a song or artist"
                placeholder="Song or artist"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={100}
                // Moves the sign out of the way so the keyboard leaves room for songs.
                onFocus={() => content.current?.scrollIntoView()}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
              {term && (
                <button
                  type="button"
                  aria-label="Clear search"
                  className="absolute right-1 top-1/2 grid size-12 -translate-y-1/2 place-items-center"
                  onClick={() => {
                    setTerm("");
                    input.current?.focus();
                  }}
                >
                  <X aria-hidden className="size-6" />
                </button>
              )}
            </form>
          </div>
        ) : (
          <p className="mx-5 my-3 rounded-xl bg-velvet p-4 text-lg">
            Keep this page open. Search comes back as soon as requests do.
          </p>
        )}

        {offline && (
          <p role="status" className="px-5 py-2 text-marigold">
            No connection. Trying again&hellip;
          </p>
        )}

        {data.open && term.trim() ? (
          <Results search={search} active={active} onPick={pick} />
        ) : (
          <Requests requests={data.requests} open={data.open} contact={data.contact} onRetry={pick} />
        )}
      </div>

      <p role="status" className="sr-only">
        {announcement}
      </p>

      {picked && (
        <Sheet label="Request this song" onClose={() => !sending && setPicked(null)}>
          <div className="flex items-center gap-4">
            <Art url={picked.artUrl} className="size-24" />
            <div className="min-w-0">
              <h2 className="text-2xl font-bold leading-tight wrap-anywhere">{picked.title}</h2>
              <p className="mt-1 text-lg text-lilac wrap-anywhere">{picked.artist}</p>
            </div>
          </div>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void send(picked);
            }}
          >
            {price ? (
              <>
                <label htmlFor="phone" className="mt-5 block text-lg font-bold">
                  M-Pesa number
                </label>
                <input
                  id="phone"
                  type="tel"
                  autoComplete="tel"
                  className="field mt-2"
                  placeholder="0712 345 678"
                  maxLength={20}
                  aria-describedby="promise"
                  value={phone}
                  onChange={(e) => setTyped(e.target.value)}
                />
                <p id="promise" className="mt-3 text-lg text-lilac">
                  If the DJ doesn&rsquo;t play it, you get your money back.
                </p>
              </>
            ) : (
              <p className="mt-5 flex items-baseline justify-between gap-4 text-lg">
                <span>Free while we&rsquo;re testing</span>
                <s className="text-lilac">KSh {fee}</s>
              </p>
            )}
            {error && (
              <p role="alert" className="mt-4 rounded-xl bg-coral p-3 font-bold text-night">
                {error}
              </p>
            )}
            <button className="btn btn-go mt-5 w-full" disabled={sending}>
              {sending ? "Sending…" : price ? `Pay KSh ${price}` : "Request this song"}
            </button>
          </form>
          <button className="btn mt-1 w-full" disabled={sending} onClick={() => setPicked(null)}>
            Pick another
          </button>
        </Sheet>
      )}
    </main>
  );
}

function Results({
  search,
  active,
  onPick,
}: {
  search: ReturnType<typeof useSongSearch>;
  active: Set<number>;
  onPick: (song: Song) => void;
}) {
  if (search.failed)
    return <p className="px-5 py-6 text-lg">Song search isn&rsquo;t answering. Wait a moment, then type again.</p>;
  if (!search.songs) return <p role="status" className="px-5 py-6 text-lg text-lilac">Searching&hellip;</p>;
  if (!search.songs.length)
    return <p role="status" className="px-5 py-6 text-lg">No songs found. Check the spelling, or try just the artist.</p>;
  return (
    <ul aria-label="Songs found" aria-busy={search.loading}>
      {search.songs.map((song) => {
        const sent = active.has(song.trackId);
        return (
          <li key={song.trackId}>
            <button
              className="flex w-full items-center gap-4 px-5 py-2.5 text-left active:bg-velvet disabled:cursor-default"
              disabled={sent}
              onClick={() => onPick(song)}
            >
              <Art url={song.artUrl} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-lg font-bold leading-snug">{song.title}</span>
                <span className="block truncate text-lilac">{song.artist}</span>
              </span>
              {sent && <span className="text-turquoise">Requested</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Requests({
  requests,
  open,
  contact,
  onRetry,
}: {
  requests: GuestRequest[];
  open: boolean;
  contact: string | null;
  onRetry: (song: Song) => void;
}) {
  if (!requests.length)
    return open ? (
      <p className="px-5 py-4 text-lg text-lilac">
        Tap a song to send it. You&rsquo;ll see here when it&rsquo;s up next.
      </p>
    ) : null;

  const next = requests.filter((r) => r.status === "queued");
  const pending = requests.filter((r) => r.payment === "pending");
  const rest = requests.filter((r) => r.status !== "queued" && r.payment !== "pending");
  return (
    <section className="px-5 pt-4" aria-labelledby="mine">
      <h2 id="mine" className="text-xl font-bold">
        Your requests
      </h2>
      <ul className="mt-3 grid gap-3" aria-live="polite">
        {pending.map((r) => (
          <li key={r.id} className="flex items-center gap-4 rounded-2xl border-2 border-turquoise p-4">
            <Art url={r.artUrl} className="size-18" />
            <div className="min-w-0">
              <p className="text-xl font-bold leading-tight text-turquoise">{PAYMENT.pending}</p>
              <p className="mt-1 line-clamp-2 leading-snug">{r.title} goes to the DJ once you&rsquo;ve paid.</p>
            </div>
          </li>
        ))}
        {next.map((r) => (
          <li key={r.id} className="turn-up flex items-center gap-4 rounded-2xl bg-marigold p-4 text-night">
            <Art url={r.artUrl} className="size-20" />
            <div className="min-w-0">
              <p className="font-sign text-2xl leading-none">{STATUS.queued}</p>
              <p className="mt-2 line-clamp-2 text-lg font-bold leading-tight">{r.title}</p>
              <p className="truncate">{r.artist}</p>
            </div>
          </li>
        ))}
        {rest.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-4 py-1">
            <Art url={r.artUrl} />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-lg font-bold leading-snug">{r.title}</p>
              <p className="truncate text-lilac">{r.artist}</p>
            </div>
            <div className="max-w-28 text-right leading-tight">
              <p className={r.status === "waiting" ? "text-turquoise" : r.payment ? "text-marigold" : "text-lilac"}>
                {r.payment ? PAYMENT[r.payment] : STATUS[r.status as Status]}
              </p>
              {open && (r.payment === "failed" || r.payment === "unconfirmed") && (
                <button
                  className="btn -mr-3 px-3 underline"
                  aria-label={`Try again: ${r.title}`}
                  onClick={() => onRetry({ trackId: r.trackId, title: r.title, artist: r.artist, artUrl: r.artUrl })}
                >
                  Try again
                </button>
              )}
            </div>
            {r.payment === "unconfirmed" && (
              <p className="mt-2 basis-full">
                If M-Pesa took the money, don&rsquo;t pay again yet. Contact {contact ?? "NovaWorks"}.
              </p>
            )}
            {r.payment === "delayed" && (
              <p className="mt-2 basis-full">
                Contact {contact ?? "NovaWorks"}
                {r.receipt && ` with M-Pesa receipt ${r.receipt}`}.
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function useSongSearch(input: string) {
  const term = input.trim();
  const [state, setState] = useState<{ term: string; songs: Song[] | null; failed: boolean }>({
    term: "",
    songs: null,
    failed: false,
  });

  useEffect(() => {
    if (!term) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?term=${encodeURIComponent(term)}`, { signal: abort.signal });
        if (!response.ok) throw new Error(String(response.status));
        const songs = (await response.json()) as Song[];
        if (!abort.signal.aborted) setState({ term, songs, failed: false });
      } catch {
        if (!abort.signal.aborted) setState({ term, songs: null, failed: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term]);

  // Older results stay up while the next ones load, so the list doesn't flash.
  const loading = state.term !== term;
  return { songs: state.songs, loading, failed: state.failed && !loading };
}
