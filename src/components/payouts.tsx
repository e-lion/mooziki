"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { changeNumber, markSent, turnDown } from "@/lib/act";
import type { SentWithdrawal } from "@/lib/earnings";
import { day, ksh } from "@/lib/format";
import type { OpenWithdrawal, Result } from "@/lib/types";

export function Payouts({ ownerKey, open, sent }: { ownerKey: string; open: OpenWithdrawal[]; sent: SentWithdrawal[] }) {
  const total = open.reduce((sum, w) => sum + w.amount, 0);
  const [done, setDone] = useState("");
  return (
    <main className="min-h-dvh pb-16">
      <header className="border-b-4 border-marigold bg-night">
        <h1 className="mx-auto max-w-2xl px-4 py-5 font-sign text-3xl leading-none text-marigold">Pay DJs</h1>
      </header>
      <div className="mx-auto max-w-2xl px-4 pt-6">
        <h2 className="text-2xl font-bold">
          {open.length === 0
            ? "Nobody is waiting"
            : `${open.length} waiting for ${ksh(total)}`}
        </h2>
        <p className="mt-1 text-lg text-lilac">
          {open.length === 0
            ? "When a DJ withdraws, it shows up here. Nothing tells you, so look in now and then."
            : "Send each one from your M-Pesa, then enter the code from its message."}
        </p>
        <p role="status" className="mt-3 font-bold text-turquoise empty:hidden">
          {done}
        </p>
        <ul className="mt-5 grid gap-5">
          {open.map((w) => (
            <Waiting key={w.id} ownerKey={ownerKey} w={w} onDone={setDone} />
          ))}
        </ul>

        {sent.length > 0 && (
          <section aria-labelledby="sent" className="mt-10">
            <h2 id="sent" className="text-2xl font-bold">
              Sent
            </h2>
            <ul className="mt-3 grid gap-3">
              {sent.map((w) => (
                <li key={w.id} className="flex items-baseline justify-between gap-4 text-lg">
                  <span className="min-w-0 wrap-anywhere">
                    {w.djName}
                    <span className="block text-base text-lilac">M-Pesa code {w.receipt}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    {ksh(w.amount)}
                    <span className="block text-base text-lilac">{day(w.at)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}

type Asking = "code" | "number" | "sure";

function Waiting({ ownerKey, w, onDone }: { ownerKey: string; w: OpenWithdrawal; onDone: (text: string) => void }) {
  const router = useRouter();
  const [asking, setAsking] = useState<Asking>("code");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function ask(next: Asking) {
    setAsking(next);
    setText("");
    setError("");
  }

  async function run(work: () => Promise<Result>, said: string) {
    setBusy(true);
    setError("");
    const result = await work().catch(() => null);
    setBusy(false);
    if (!result?.ok) return setError(result?.error ?? "That didn't save. Check your connection and try again.");
    ask("code");
    onDone(said);
    router.refresh();
  }

  const field = `${asking}-${w.id}`;
  return (
    <li className="rounded-2xl bg-night p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="min-w-0 text-xl font-bold wrap-anywhere">{w.djName}</h3>
        <p className="text-lilac">
          Booth {w.code}, asked {day(w.at)}
        </p>
      </div>
      <p className="mt-3 font-sign text-3xl leading-none text-marigold">{ksh(w.amount)}</p>
      <p className="mt-2 text-2xl font-bold select-all">{w.phone}</p>
      <p className="mt-1 text-lg text-lilac">
        {w.songs} paid {w.songs === 1 ? "request" : "requests"} played,{" "}
        {w.sentBefore ? `${ksh(w.sentBefore)} sent before` : "first withdrawal"}
      </p>

      {asking === "sure" ? (
        <div className="mt-5">
          <p className="text-lg">
            Turn this down? The {ksh(w.amount)} goes back to {w.djName}&rsquo;s earnings, and they can ask again.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button className="btn btn-quiet" disabled={busy} onClick={() => ask("code")}>
              Keep it
            </button>
            <button
              className="btn btn-go"
              disabled={busy}
              onClick={() => run(() => turnDown(ownerKey, w.id), `Turned down ${w.djName}'s ${ksh(w.amount)}.`)}
            >
              Turn down
            </button>
          </div>
        </div>
      ) : (
        <form
          noValidate
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (asking === "code")
              void run(() => markSent(ownerKey, w.id, text), `Marked ${w.djName}'s ${ksh(w.amount)} sent.`);
            else void run(() => changeNumber(ownerKey, w.id, text), `Changed ${w.djName}'s number.`);
          }}
        >
          <label htmlFor={field} className="block text-lg font-bold">
            {asking === "code" ? "M-Pesa code" : `New number for ${w.djName}`}
          </label>
          <div className="mt-2 flex flex-wrap gap-3">
            <input
              key={field}
              id={field}
              type={asking === "code" ? "text" : "tel"}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="field min-w-0 flex-1 basis-48"
              placeholder={asking === "code" ? "ULSP17OL1Z" : "0712 345 678"}
              maxLength={20}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button className="btn btn-go flex-1 sm:flex-none" disabled={busy}>
              {asking === "code" ? "Mark sent" : "Save number"}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-coral p-3 font-bold text-night">
          {error}
        </p>
      )}
      {asking !== "sure" && (
        <div className="mt-2 flex flex-wrap gap-x-6">
          <button className="btn px-0 underline" disabled={busy} onClick={() => ask(asking === "code" ? "number" : "code")}>
            {asking === "code" ? "Change number" : "Keep the old number"}
          </button>
          {asking === "code" && (
            <button className="btn px-0 underline" disabled={busy} onClick={() => ask("sure")}>
              Turn down
            </button>
          )}
        </div>
      )}
    </li>
  );
}
