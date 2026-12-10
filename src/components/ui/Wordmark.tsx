import Link from "next/link";

/** Lowercase wordmark with a small orange "location dot". */
export function Wordmark() {
  return (
    <Link href="/" className="inline-flex items-baseline gap-[2px] text-[20px] font-semibold tracking-[-0.06em] text-ink">
      noth
      <span className="inline-block h-[6px] w-[6px] rounded-full bg-ember" aria-hidden />
    </Link>
  );
}
