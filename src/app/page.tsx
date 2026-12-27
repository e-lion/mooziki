import Link from "next/link";
import { JoinBooth } from "@/components/home-forms";
import { Livery } from "@/components/livery";

export default function Home() {
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="pt-10 sm:pt-16">
        <div className="mx-auto max-w-5xl px-5">
          <h1 className="sign text-[clamp(3rem,15vw,8.5rem)]">Mooziki</h1>
          <p className="mt-6 max-w-md text-balance text-xl sm:text-2xl">
            Send the DJ a song from your phone. No app, no account.
          </p>
        </div>
        <Livery className="mt-4 sm:h-24" />
      </header>

      <section
        aria-labelledby="join"
        className="mx-auto mt-6 grid w-full max-w-5xl gap-x-16 gap-y-4 px-5 md:grid-cols-2"
      >
        <div>
          <h2 id="join" className="text-2xl font-bold">
            Request a song
          </h2>
          <p className="mt-1 max-w-sm text-lg text-lilac">
            Scan the DJ&rsquo;s code with your camera, or type the letters under it.
          </p>
        </div>
        <JoinBooth />
      </section>

      <footer className="mx-auto mt-auto w-full max-w-5xl px-5 pt-10 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {/* Quiet on purpose: nearly everyone here is a guest. */}
        <Link href="/dj" className="inline-flex min-h-11 items-center text-lilac underline underline-offset-4">
          Are you a DJ?
        </Link>
      </footer>
    </main>
  );
}
