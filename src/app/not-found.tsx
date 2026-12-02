import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-8 md:px-24">
      <p className="label text-p1">Link lost · no data for 20 s</p>
      <h1 className="text-headline font-semibold">This page isn&apos;t on the network.</h1>
      <Link href="/" className="label text-signal underline">
        Back to the pit wall
      </Link>
    </main>
  );
}
