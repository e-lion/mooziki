import Link from "next/link";
import { Livery } from "@/components/livery";

export default function NotFound() {
  return (
    <main className="min-h-dvh pt-16">
      <div className="mx-auto max-w-xl px-5">
        <h1 className="sign text-4xl">No booth here</h1>
        <p className="mt-5 text-lg">
          The link may be missing a few characters. Scan the DJ&rsquo;s code again, or type it on the
          home page.
        </p>
      </div>
      <Livery className="my-6" />
      <div className="mx-auto max-w-xl px-5">
        <Link href="/" className="btn btn-go">
          Go to the home page
        </Link>
      </div>
    </main>
  );
}
