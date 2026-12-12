// The Sylo logo: a lit point inside broken rings.

/* eslint-disable @next/next/no-img-element */
export function Logo({ className = "size-8 rounded-lg" }: { className?: string }) {
  return <img src="/brand/sylo-96.png" alt="" aria-hidden className={`${className} shrink-0 ring-1 ring-white/10`} />;
}
