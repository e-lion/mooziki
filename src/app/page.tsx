import { JoinBooth, OpenBooth, ReturnToBooth } from "@/components/home-forms";
import { Livery } from "@/components/livery";

export default function Home() {
  return (
    <main className="min-h-dvh pb-12">
      <header className="pt-10 sm:pt-16">
        <div className="mx-auto max-w-5xl px-5">
          <h1 className="sign text-[clamp(3rem,15vw,8.5rem)]">Mooziki</h1>
          <p className="mt-6 max-w-md text-balance text-xl sm:text-2xl">
            Send the DJ a song from your phone. No app, no account.
          </p>
        </div>
        <Livery className="mt-4 sm:h-24" />
      </header>

      <div className="mx-auto mt-6 grid max-w-5xl gap-10 px-5 md:grid-cols-2 md:gap-16">
        <section aria-labelledby="join">
          <h2 id="join" className="text-2xl font-bold">
            Request a song
          </h2>
          <p className="mt-1 mb-4 text-lg text-lilac">
            Scan the DJ&rsquo;s code with your camera, or type the letters under it.
          </p>
          <JoinBooth />
        </section>
        <section aria-labelledby="open">
          <h2 id="open" className="text-2xl font-bold">
            Playing tonight?
          </h2>
          <p className="mt-1 mb-4 text-lg text-lilac">
            Open a booth and get a code your crowd can scan.
          </p>
          <OpenBooth />
          <ReturnToBooth />
        </section>
      </div>
    </main>
  );
}
