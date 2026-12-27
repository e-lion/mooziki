"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { findBooth, openBooth } from "@/app/actions";
import { useStored } from "@/hooks/use-stored";

const OFFLINE = "Couldn't connect. Check your connection and try again.";

function OneField({
  id,
  label,
  button,
  busy,
  submit,
  ...input
}: {
  id: string;
  label: string;
  button: string;
  busy: string;
  /** Resolves to where to go next, or an error to show. */
  submit: (value: string) => Promise<{ to: string } | { error: string }>;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "id">) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const value = String(new FormData(e.currentTarget).get(id) ?? "");
        setError("");
        start(async () => {
          try {
            const result = await submit(value);
            if ("to" in result) router.push(result.to);
            else setError(result.error);
          } catch {
            setError(OFFLINE);
          }
        });
      }}
    >
      <label htmlFor={id} className="mb-2 block font-bold">
        {label}
      </label>
      <input
        id={id}
        name={id}
        className="field"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        {...input}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 font-bold text-coral">
          {error}
        </p>
      )}
      <button className="btn btn-go mt-3 w-full" disabled={pending}>
        {pending ? busy : button}
      </button>
    </form>
  );
}

export function JoinBooth() {
  return (
    <OneField
      id="code"
      label="Booth code"
      button="Find the booth"
      busy="Finding…"
      autoCapitalize="characters"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      maxLength={12}
      submit={async (code) => {
        const r = await findBooth(code);
        return r.ok ? { to: `/r/${r.data}` } : { error: r.error };
      }}
    />
  );
}

export function OpenBooth() {
  return (
    <OneField
      id="dj"
      label="Your DJ name"
      button="Open a booth"
      busy="Opening…"
      autoComplete="nickname"
      maxLength={40}
      submit={async (name) => {
        const r = await openBooth(name);
        return r.ok ? { to: `/booth/${r.data.key}` } : { error: r.error };
      }}
    />
  );
}

export function ReturnToBooth() {
  const saved = useStored("mooziki_booth");
  if (!saved) return null;
  let booth: { key?: unknown; djName?: unknown };
  try {
    booth = JSON.parse(saved);
  } catch {
    return null;
  }
  if (typeof booth?.key !== "string") return null;
  return (
    <Link href={`/booth/${encodeURIComponent(booth.key)}`} prefetch={false} className="btn btn-quiet mt-3 w-full">
      Go back to {String(booth.djName)}&rsquo;s booth
    </Link>
  );
}
