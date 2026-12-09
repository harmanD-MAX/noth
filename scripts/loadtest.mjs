// Load test: many simulated users (each with its own IP) hitting the hot, cached paths.
// Usage: BASE=http://localhost:3100 node scripts/loadtest.mjs
import autocannon from "autocannon";

const BASE = process.env.BASE ?? "http://localhost:3100";
const DURATION = Number(process.env.SECONDS ?? 15);
const CONNECTIONS = Number(process.env.CONNECTIONS ?? 50);
const ip = () => `10.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}`;

const scenarios = [
  { name: "Home page", path: "/" },
  { name: "Place search (cached)", path: "/api/geo/search?q=lisbon" },
  { name: "Sights for Amsterdam (cached)", path: "/api/places?lat=52.3731&lng=4.8925&r=13&bbox=4.7288,52.2782,5.0792,52.4311&cc=NL" },
  { name: "Hotels in Zurich (cached)", path: "/api/hotels?lat=47.3744&lng=8.5410&r=8&wd=Q72&name=Zurich" },
];

for (const s of scenarios) {
  const r = await autocannon({
    url: BASE + s.path,
    connections: CONNECTIONS,
    duration: DURATION,
    requests: [{ setupRequest: (req) => ({ ...req, headers: { ...req.headers, "x-forwarded-for": ip() } }) }],
  });
  const ok = r["2xx"];
  console.log(
    `${s.name.padEnd(32)} ${String(Math.round(r.requests.average)).padStart(6)} req/s   p50 ${String(r.latency.p50).padStart(4)} ms   p99 ${String(r.latency.p99).padStart(5)} ms   ok ${ok}  non-2xx ${r.non2xx}  errors ${r.errors}`,
  );
}
