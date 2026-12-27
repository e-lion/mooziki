import type { Metadata } from "next";
import Link from "next/link";
import { OpenBooth, ReturnToBooth } from "@/components/home-forms";
import { Livery } from "@/components/livery";

export const metadata: Metadata = {
  title: "Open a DJ booth on Mooziki",
  description: "Get a code your crowd can scan to request songs. You keep half of what guests pay for each one you play.",
};

export default function DjPage() {
  return (
    <main className="min-h-dvh pt-10 pb-12 sm:pt-16">
      <div className="mx-auto max-w-xl px-5">
        <h1 className="sign text-4xl sm:text-5xl">Open a booth</h1>
        <p className="mt-5 text-xl text-balance">
          Get a code your crowd can scan. You keep half of what guests pay for each song you play.
        </p>
      </div>
      <Livery className="my-4" />
      <div className="mx-auto max-w-xl px-5">
        <OpenBooth />
        <ReturnToBooth />
        <Link href="/" className="mt-4 inline-flex min-h-11 items-center text-lilac underline underline-offset-4">
          Request a song instead
        </Link>
      </div>
    </main>
  );
}
