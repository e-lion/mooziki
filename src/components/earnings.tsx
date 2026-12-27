"use client";

import { useState } from "react";
import { day, ksh } from "@/lib/format";
import { MIN_WITHDRAWAL, type Earnings, type Result } from "@/lib/types";
import { Sheet } from "./sheet";

export function EarningsSheet({
  earned,
  onWithdraw,
  onClose,
}: {
  earned: Earnings;
  onWithdraw: (phone: string | null) => Promise<Result<number> | null>;
  onClose: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { ready, soon, requests, contact } = earned;
  const open = earned.withdrawals.find((w) => w.state === "requested");
  const number = <span className="whitespace-nowrap">{earned.phone}</span>;
  const past = earned.withdrawals.filter((w) => w.state !== "requested");

  async function withdraw() {
    setBusy(true);
    setError("");
    const result = await onWithdraw(earned.phone ? null : phone);
    setBusy(false);
    if (!result?.ok) setError(result?.error ?? "That didn't go through. Check your connection and try again.");
  }

  return (
    <Sheet label="Your earnings" onClose={onClose}>
      <h2 className="text-xl font-bold">Ready to withdraw</h2>
      <p className="sign mt-2 text-5xl">{ksh(ready)}</p>
      {soon > 0 && <p className="mt-4 text-lg text-turquoise">{ksh(soon)} more within a day</p>}
      <p className={`text-lg text-lilac ${soon > 0 ? "mt-2" : "mt-4"}`}>
        You get half of what guests pay for each song you play
        {requests > 0 && `: ${requests} paid ${requests === 1 ? "request" : "requests"} so far`}.
      </p>

      <div role="status">
        {open && (
          <p className="mt-5 rounded-xl bg-night p-4 text-lg">
            You asked for <strong>{ksh(open.amount)}</strong> on {day(open.at)}. Mooziki will send it to {number}.
          </p>
        )}
      </div>

      {!open && ready < MIN_WITHDRAWAL && (
        <p className="mt-5 text-lg">You can withdraw once {ksh(MIN_WITHDRAWAL)} is ready.</p>
      )}
      {!open && ready >= MIN_WITHDRAWAL && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void withdraw();
          }}
        >
          {!earned.phone && (
            <>
              <label htmlFor="payout" className="mt-5 block text-lg font-bold">
                Your M-Pesa number
              </label>
              <input
                id="payout"
                type="tel"
                autoComplete="tel"
                className="field mt-2"
                placeholder="0712 345 678"
                maxLength={20}
                aria-describedby="locked"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <p id="locked" className="mt-2 text-lg text-lilac">
                Check it carefully. All your earnings go here, and you can&rsquo;t change it yourself later.
              </p>
            </>
          )}
          {error && (
            <p role="alert" className="mt-4 rounded-xl bg-coral p-3 font-bold text-night">
              {error}
            </p>
          )}
          <button className="btn btn-go mt-5 w-full" disabled={busy}>
            {busy ? "Asking…" : `Withdraw ${ksh(ready)}`}
          </button>
        </form>
      )}
      {earned.phone && (
        <p className="mt-3 text-lg text-lilac wrap-anywhere">
          {!open && <>Goes to {number}. </>}
          {contact && `To change the number, contact ${contact}.`}
        </p>
      )}

      {past.length > 0 && (
        <section aria-labelledby="past" className="mt-6">
          <h3 id="past" className="text-xl font-bold">
            Past withdrawals
          </h3>
          <ul className="mt-2 grid gap-3">
            {past.map((w) => (
              <li key={w.id} className="flex items-baseline justify-between gap-4 text-lg">
                <span>
                  {ksh(w.amount)}
                  <span className="block text-base text-lilac">
                    {w.state === "sent" ? `M-Pesa code ${w.receipt}` : "Not sent. It's back in your earnings."}
                  </span>
                </span>
                <span className="shrink-0 text-lilac">{day(w.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <button className="btn btn-quiet mt-6 w-full" onClick={onClose}>
        Close
      </button>
    </Sheet>
  );
}
