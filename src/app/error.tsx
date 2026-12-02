"use client";

import Link from "next/link";

/** Route-level error UI, inside the root layout (tower, Chip and fonts stay). */
export default function RouteError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-8 md:px-24">
      <p className="label text-p1">Link lost · this page failed to load</p>
      <h1 className="text-headline font-semibold">Something on this page broke.</h1>
      <p className="max-w-[52ch] text-mist">Try again, or head back to the pit wall. Nothing you did caused this.</p>
      <div className="flex gap-4">
        <button type="button" onClick={retry} className="label border border-rule-strong px-4 py-3 text-paper hover:border-signal">
          Try again
        </button>
        <Link href="/" className="label px-4 py-3 text-signal underline">
          Back to the pit wall
        </Link>
      </div>
    </main>
  );
}
