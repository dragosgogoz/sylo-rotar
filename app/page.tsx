// The fan page goes here (Cretzu). Until then: the skeleton's list of addresses.

const GETS = ["/api/site", "/api/state", "/api/cases/c-007", "/api/cases/c-007/route"];
const POSTS = [
  "/api/cases",
  "/api/cases/<id>/blink",
  "/api/cases/<id>/assign",
  "/api/cases/<id>/status",
  "/api/sim",
];

export default function Home() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">Sylo</h1>
      <p className="mt-2">
        Skeleton. Every address answers with fixed example data. The shapes are in{" "}
        <code>lib/shapes.ts</code> and the contract is at the end of <code>docs/FRONTEND.md</code>.
      </p>
      <h2 className="mt-6 font-semibold">GET</h2>
      <ul className="mt-2 list-disc pl-6">
        {GETS.map((address) => (
          <li key={address}>
            {/* These are data addresses, not pages, so a plain link is right. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a className="underline" href={address}>
              {address}
            </a>
          </li>
        ))}
      </ul>
      <h2 className="mt-6 font-semibold">POST</h2>
      <ul className="mt-2 list-disc pl-6">
        {POSTS.map((address) => (
          <li key={address}>
            <code>{address}</code>
          </li>
        ))}
      </ul>
    </main>
  );
}
