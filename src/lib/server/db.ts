import "server-only";
import postgres from "postgres";

/**
 * Postgres + PostGIS (docker compose up -d). Optional at runtime: if DATABASE_URL is
 * missing or the DB is down, callers fall back (file cache, no history) instead of failing.
 *
 * Tables
 *  - api_cache       upstream answers with expiry (shared by every user)
 *  - pois            every sight/restaurant we've seen, as PostGIS points (spatial queries)
 *  - rate_snapshots  hotel price per site per stay, over time → "price dropped since…"
 *  - out_clicks      affiliate exits (sub_id = tripId_itemId) for booking reconciliation
 *  - shared_trips    view-only trip links
 *  - decks/deck_votes squad swipe-voting on destinations
 *  - referrals       friends who came in through someone's link (promoter stats)
 *  - backups         end-to-end encrypted trip backups (unreadable to the server)
 */

type Sql = ReturnType<typeof postgres>;

const g = globalThis as unknown as { __nothSql?: Sql; __nothMigrated?: Promise<boolean>; __nothMigratedN?: number };

const MIGRATIONS = [
  `CREATE EXTENSION IF NOT EXISTS postgis`,
  `CREATE TABLE IF NOT EXISTS api_cache (
     key text PRIMARY KEY,
     value jsonb NOT NULL,
     expires_at timestamptz NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS api_cache_expires ON api_cache (expires_at)`,
  `CREATE TABLE IF NOT EXISTS pois (
     id text PRIMARY KEY,
     source text NOT NULL,
     name text NOT NULL,
     category text NOT NULL,
     popularity real NOT NULL DEFAULT 0,
     description text,
     photo text,
     url text,
     geom geography(Point, 4326) NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS pois_geom ON pois USING gist (geom)`,
  `CREATE TABLE IF NOT EXISTS rate_snapshots (
     hotel_id text NOT NULL,
     check_in date NOT NULL,
     check_out date NOT NULL,
     site text NOT NULL,
     per_night_usd numeric(10,2) NOT NULL,
     seen_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS rate_snapshots_lookup ON rate_snapshots (hotel_id, check_in, check_out, seen_at DESC)`,
  `CREATE TABLE IF NOT EXISTS out_clicks (
     id bigserial PRIMARY KEY,
     sub_id text NOT NULL,
     host text NOT NULL,
     at timestamptz NOT NULL DEFAULT now()
   )`,
  // View-only shared trips: a snapshot of the owner's trip (owner = device id, never shown).
  `CREATE TABLE IF NOT EXISTS shared_trips (
     id text PRIMARY KEY,
     owner text NOT NULL,
     ref text NOT NULL,
     trip jsonb NOT NULL,
     views integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  // Squad decks: destinations friends swipe on; the winner becomes the owner's trip.
  `CREATE TABLE IF NOT EXISTS decks (
     id text PRIMARY KEY,
     owner text NOT NULL,
     ref text NOT NULL,
     title text NOT NULL,
     options jsonb NOT NULL,
     params jsonb NOT NULL,
     closes_at timestamptz NOT NULL,
     closed boolean NOT NULL DEFAULT false,
     winner integer,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS deck_votes (
     deck_id text NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
     voter text NOT NULL,
     option integer NOT NULL,
     vote smallint NOT NULL,
     emoji text,
     nick text,
     at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (deck_id, voter, option)
   )`,
  // Crew: who's on a group trip (owner + friends who joined via invite or a squad vote). Nicknames only.
  `CREATE TABLE IF NOT EXISTS crew (
     trip_id text NOT NULL,
     member text NOT NULL,
     nick text,
     role text NOT NULL,
     joined_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (trip_id, member)
   )`,
  `ALTER TABLE decks ADD COLUMN IF NOT EXISTS trip_id text`,
  `CREATE INDEX IF NOT EXISTS out_clicks_at ON out_clicks (at)`,
  `CREATE INDEX IF NOT EXISTS shared_trips_owner ON shared_trips (owner)`,
  `CREATE INDEX IF NOT EXISTS decks_owner ON decks (owner, created_at)`,
  // Group plan answers beyond destination swipes: which dates work, preferred trip style.
  `CREATE TABLE IF NOT EXISTS deck_answers (
     deck_id text NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
     voter text NOT NULL,
     kind text NOT NULL,
     value jsonb NOT NULL,
     nick text,
     at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (deck_id, voter, kind)
   )`,
  // Promoters: who brought whom (anonymous device ids; ref = short HMAC of the promoter's id).
  `CREATE TABLE IF NOT EXISTS referrals (
     ref text NOT NULL,
     visitor text NOT NULL,
     kind text NOT NULL,
     at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (ref, visitor, kind)
   )`,
  `CREATE INDEX IF NOT EXISTS referrals_ref ON referrals (ref)`,
  // End-to-end encrypted trip backups. The server never sees the recovery code or the decryption key:
  // id = hash of the code, verifier = hash of a proof derived from it, blob = AES-GCM ciphertext.
  `CREATE TABLE IF NOT EXISTS backups (
     id text PRIMARY KEY,
     owner text NOT NULL,
     verifier text NOT NULL,
     blob text NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  `ALTER TABLE crew ADD COLUMN IF NOT EXISTS origin_code text`,
  `CREATE TABLE IF NOT EXISTS users (
     id text PRIMARY KEY,
     google_sub text UNIQUE NOT NULL,
     email text UNIQUE NOT NULL,
     google_name text,
     display_name text,
     avatar text,
     created_at timestamptz NOT NULL DEFAULT now(),
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS user_trips (
     id text NOT NULL,
     user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     trip jsonb NOT NULL,
     deleted boolean NOT NULL DEFAULT false,
     updated_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (id, user_id)
   )`,
  `CREATE INDEX IF NOT EXISTS user_trips_user ON user_trips (user_id, updated_at DESC)`,
  `ALTER TABLE shared_trips ADD COLUMN IF NOT EXISTS creator_name text`,
];

export function sql(): Sql | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  // Hosted Postgres (Heroku, Neon, Supabase…) requires TLS: encrypt the connection unless it's local.
  const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
  g.__nothSql ??= postgres(url, {
    max: Number(process.env.DB_POOL_MAX ?? 8),
    idle_timeout: 30,
    connect_timeout: 5,
    onnotice: () => {},
    ssl: local ? false : { rejectUnauthorized: process.env.DB_SSL_STRICT === "1" },
    prepare: !process.env.DATABASE_URL?.includes("pgbouncer"),
  });
  return g.__nothSql;
}

/** Runs migrations once per process. Resolves false if the DB is unavailable. */
export function dbReady(): Promise<boolean> {
  const s = sql();
  if (!s) return Promise.resolve(false);
  // Re-run when the migration list grows (dev hot reload keeps globalThis across edits).
  if (g.__nothMigratedN !== MIGRATIONS.length) {
    g.__nothMigrated = undefined;
    g.__nothMigratedN = MIGRATIONS.length;
  }
  g.__nothMigrated ??= (async () => {
    try {
      for (const m of MIGRATIONS) await s.unsafe(m);
      return true;
    } catch (e) {
      console.warn("[db] unavailable, continuing without it:", e instanceof Error ? e.message : e);
      g.__nothMigrated = undefined; // retry on a later request
      return false;
    }
  })();
  return g.__nothMigrated;
}

/**
 * Housekeeping at most once an hour per process: expired cache rows, old price history, old click logs,
 * finished votes. Keeps the database small (hosted plans are billed by rows / size).
 */
let lastMaintain = 0;
async function maintain(s: Sql) {
  if (Date.now() - lastMaintain < 3_600_000) return;
  lastMaintain = Date.now();
  try {
    await s`DELETE FROM api_cache WHERE expires_at < now()`;
    await s`DELETE FROM rate_snapshots WHERE seen_at < now() - interval '120 days'`;
    await s`DELETE FROM out_clicks WHERE at < now() - interval '400 days'`;
    await s`DELETE FROM decks WHERE closes_at < now() - interval '90 days'`;
    await s`DELETE FROM referrals WHERE at < now() - interval '400 days'`;
  } catch (e) {
    console.warn("[db] maintenance skipped:", e instanceof Error ? e.message : e);
  }
}

/** Run a DB task if the DB is up; never throws. */
export async function withDb<T>(fn: (s: Sql) => Promise<T>): Promise<T | null> {
  if (!(await dbReady())) return null;
  void maintain(sql()!);
  try {
    return await fn(sql()!);
  } catch (e) {
    console.warn("[db]", e instanceof Error ? e.message : e);
    return null;
  }
}
