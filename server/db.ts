import { config } from "./config.js";

type Row = Record<string, any>;
type Query = <T = Row>(text: string, params?: unknown[]) => Promise<T[]>;
export let q: Query;
/** Runs `fn` in one transaction. */
export let tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>;
/** True when this process holds the keeper lock, so two copies never pay out twice. */
export let takeKeeperLock: () => Promise<boolean>;

const SCHEMA = `
create table if not exists media(id text primary key, mime text not null, bytes bytea not null);
create table if not exists meta(id text primary key, body jsonb not null);
create table if not exists coins(
  mint text primary key, launch_id text unique not null, status text not null default 'draft',
  name text not null, symbol text not null, description text not null default '', image text not null,
  links jsonb not null default '{}', uri text not null, creator text not null,
  quote_mint text not null, quote_symbol text not null, quote_decimals int not null, quote_program text not null,
  tax_bps int, alloc jsonb not null, shares jsonb not null, create_sig text, sample boolean not null default false,
  graduated boolean not null default false, price double precision, mcap double precision, mcap_usd double precision,
  progress double precision, volume_24h double precision, change_24h double precision, holders int,
  next_draw timestamptz, created_at timestamptz not null default now(), launched_at timestamptz);
create table if not exists receipts(
  id bigserial primary key, mint text not null references coins(mint), route text not null, kind text not null,
  amount numeric not null, asset text not null, recipients int not null default 0, note text not null default '',
  sig text unique, status text not null default 'pending', last_height bigint, effect jsonb not null default '{}',
  created_at timestamptz not null default now(), settled_at timestamptz);
create index if not exists receipts_mint on receipts(mint, id desc);
create index if not exists receipts_pending on receipts(status) where status='pending';
create table if not exists owed(mint text not null, wallet text not null, amount numeric not null default 0,
  paid numeric not null default 0, primary key(mint, wallet));
create table if not exists claims(mint text not null, wallet text not null, status text not null default 'pending',
  at timestamptz not null default now(), primary key(mint, wallet));
create table if not exists draws(id bigserial primary key, mint text not null, slot bigint not null, entrants jsonb not null,
  winner text, receipt bigint, created_at timestamptz not null default now());
create table if not exists mints(address text primary key, n text not null, looks int not null, found_at timestamptz not null default now(),
  used_by text, used_at timestamptz);
create table if not exists settings(k text primary key, v text not null);
create table if not exists plays(id text primary key, seed bigint not null, used boolean not null default false, started_at timestamptz not null default now());
create table if not exists entries(round bigint not null, ends timestamptz not null, wallet text not null, name text not null, score int not null, coins int not null default 0,
  seed bigint not null, flaps jsonb not null, ip text not null default '', held numeric, at timestamptz not null default now(), primary key(round, wallet));
create table if not exists rounds(round bigint primary key, ends timestamptz not null, pot numeric not null, status text not null, sig text, last_height bigint,
  winners jsonb not null default '[]', settled_at timestamptz);
create table if not exists scores(id bigserial primary key, name text not null, score int not null, coins int not null default 0, at timestamptz not null default now());
create index if not exists scores_best on scores(name, score desc);
create table if not exists prices(mint text not null, t bigint not null, price double precision not null, primary key(mint, t));
`;

export async function openDb() {
  if (config.databaseUrl) {
    const { default: pg } = await import("pg");
    // Raw integer amounts can pass 2^53, so numerics stay strings.
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: 8,
      ssl: /render\.com|sslmode=require/.test(config.databaseUrl) ? true : undefined,
    });
    q = async (t, p) => (await pool.query(t, p as any[])).rows as any;
    tx = async (fn) => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const r = await fn(async (t, p) => (await c.query(t, p as any[])).rows as any);
        await c.query("commit");
        return r;
      } catch (e) {
        await c.query("rollback");
        throw e;
      } finally {
        c.release();
      }
    };
    let held: any = null;
    takeKeeperLock = async () => {
      if (held) return true;
      const c = await pool.connect();
      const ok = (await c.query("select pg_try_advisory_lock(7263541) ok")).rows[0].ok;
      if (!ok) return c.release(), false;
      held = c;
      c.on("error", () => (held = null));
      return true;
    };
    await pool.query(SCHEMA);
  } else if (process.env.NODE_ENV === "production") {
    // A hosted preview with no database: the board is empty and launches are off (see chainReady).
    q = async () => [];
    tx = async () => { throw new Error("No database"); };
    takeKeeperLock = async () => false;
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const db = await PGlite.create(process.env.PGLITE_DIR || "./.data");
    q = async (t, p) => (await db.query(t, p as any[])).rows as any;
    tx = (fn) => db.transaction((c) => fn(async (t, p) => (await c.query(t, p as any[])).rows as any)) as any;
    takeKeeperLock = async () => true;
    await db.exec(SCHEMA);
  }
}
