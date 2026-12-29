import express, { type Request, type Response, type NextFunction } from "express";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chainReady, config } from "./config.js";
import { openDb, q } from "./db.js";
import { keeper, vaultKey } from "./keys.js";
import { Problem, explain, prepareLaunch, relock, settleLaunch, submitStep, toRaw } from "./launch.js";
import { claim, nextClaim, spendable, startKeeper } from "./keeper.js";
import { COIN_DECIMALS, build, cached, forget, global, pairs, pendingTax, pk, resolvePair, trade, type Coin } from "./chain.js";
import { isAddress, type RouteKind } from "../shared/routes.js";
import { checklist } from "./setup.js";
import { keepStocked, stock, stopFinder } from "./vanity.js";
import { seasonState, signIn } from "./season.js";
import { boards, saveRun, startRun } from "./scores.js";
import { moveSamples, seedSamples } from "./sample.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((_q, r, n) => { r.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin" }); n(); });
app.use("/api/launch/prepare", express.json({ limit: "6mb" }));
app.use(express.json({ limit: "64kb" }));

const hits = new Map<string, number[]>();
const limit = (name: string, max: number, seconds: number) => (req: Request, _r: Response, next: NextFunction) => {
  const k = `${name}:${req.ip}`, now = Date.now();
  const list = (hits.get(k) ?? []).filter((t) => now - t < seconds * 1000);
  if (list.length >= max) return next(new Problem("Too many requests. Wait a moment and try again.", 429));
  list.push(now); hits.set(k, list);
  if (hits.size > 20_000) hits.clear();
  next();
};
const run = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  fn(req, res).then((v) => { if (!res.headersSent) res.json(v); }, next);
const needChain = () => { if (!chainReady()) throw new Problem("This is a preview, so it isn't connected to Solana yet.", 503); };

const LIST = `mint,name,symbol,image,quote_symbol,quote_mint,quote_decimals,tax_bps,alloc,shares,status,graduated,price,mcap,mcap_usd,progress,volume_24h,change_24h,holders,launched_at,sample`;
const find = async (mint: unknown) => {
  const [c] = isAddress(mint) ? await q("select * from coins where mint=$1 and status in ('live','unlocked')", [mint]) : [];
  if (!c) throw new Problem("We can't find that coin.", 404);
  return c as Coin;
};

app.get("/health", (_q, r) => void r.send("ok"));
app.get("/api/status", run(async () => {
  const base = { ready: (await checklist()).live, trading: chainReady(), sample: config.sample, platformBps: config.platformBps, platformSolBps: config.platformSolBps };
  if (!base.trading) return { ...base, tax: { on: true, max: 100 } };
  const g = await global();
  return { ...base, keeper: keeper().publicKey.toBase58(), vanity: await stock(), tax: { on: g.creatorFeeConfigurable, max: Number(g.maxConfigurableCreatorFeeBps.toString()) } };
}));
const DEMO_PAIRS = [
  { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Solana", image: "", decimals: 9, program: "", kind: "sol" },
  { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", name: "USD Coin", image: "", decimals: 6, program: "", kind: "stable" },
];
app.get("/api/pairs", run(async () => (chainReady() ? pairs() : DEMO_PAIRS)));
app.get("/api/pairs/:mint", limit("pair", 30, 60), run(async (req) => {
  needChain();
  if (!isAddress(req.params.mint)) throw new Problem("That is not a Solana address.");
  return (await resolvePair(req.params.mint).catch(() => { throw new Problem("Pump.fun will not pair with that token."); })).pair;
}));
app.get("/api/coins", run(async (req) => {
  const order = { live: "(select max(id) from receipts r where r.mint=coins.mint and r.status='confirmed' and r.kind<>'fuel') desc nulls last, launched_at desc", new: "launched_at desc nulls last", mcap: "mcap_usd desc nulls last", volume: "volume_24h desc nulls last" }[String(req.query.sort)] ?? "launched_at desc nulls last";
  const s = String(req.query.q ?? "").trim().slice(0, 60);
  return q(`select ${LIST}, (select coalesce(sum(amount),0)::text from receipts r where r.mint=coins.mint and r.status='confirmed' and r.kind='collect') collected,
              (select coalesce(json_agg(x.price order by x.t),'[]') from (select t,price from prices p where p.mint=coins.mint and t % 300 = 0 order by t desc limit 60) x) spark,
              (select json_build_object('id',r.id,'kind',r.kind,'asset',r.asset,'amount',r.amount::text,'created_at',r.created_at) from receipts r where r.mint=coins.mint and r.status='confirmed' and r.kind<>'fuel' order by r.id desc limit 1) last
            from coins where status='live' and ($1='' or name ilike '%'||$1||'%' or symbol ilike '%'||$1||'%' or mint=$1) order by ${order} limit 100`, [s.replace(/[%_\\]/g, "\\$&")]);
}));
app.get("/api/setup", limit("setup", 30, 60), run(async () => checklist()));
app.get("/api/live", run(async () => cached("live", 2000, () =>
  q(`select r.id::int id,r.mint,r.route,r.kind,r.asset,r.amount::text amount,r.recipients,r.created_at,c.symbol,c.image,c.quote_symbol,c.quote_decimals
     from receipts r join coins c on c.mint=r.mint where r.status='confirmed' and r.kind not in ('fuel','sweep') and c.status='live' order by r.id desc limit 20`))));
app.get("/api/coins/:mint", run(async (req) => {
  const c = await find(req.params.mint);
  const [receipts, totals, prices] = await Promise.all([
    q("select id,route,kind,amount::text,asset,recipients,note,sig,status,created_at from receipts where mint=$1 and kind<>'fuel' and status in ('confirmed','pending') order by id desc limit 60", [c.mint]),
    q("select route,kind,asset,sum(amount)::text amount,sum(recipients)::int recipients,count(*)::int n from receipts where mint=$1 and status='confirmed' group by 1,2,3", [c.mint]),
    q("select t::int t, price from prices where mint=$1 order by t desc limit 3000", [c.mint]),
  ]);
  const { launch_id: _l, ...pub } = c;
  return { ...pub, receipts, totals, prices: prices.reverse(), vault: await vaultState(c) };
}));
async function vaultState(c: Coin) {
  const kinds = [...new Set(c.shares.map((s) => s.route))].filter((r): r is RouteKind => ["burn", "holders", "liquidity", "vault"].includes(r));
  const custody = kinds.filter((k) => !(k === "vault" && ["split", "season"].includes(c.alloc.vault?.template)));
  const [draw] = await q("select id,slot::text from draws where mint=$1 and winner is null order by id desc limit 1", [c.mint]);
  if (c.sample || !chainReady()) return { pending: c.sample ? "184000000" : "0", balances: c.sample ? Object.fromEntries(custody.map((k, i) => [k, String(61000000 * (i + 1))])) : {}, wallets: {}, nextClaim: 0, nextDraw: c.next_draw, drawSlot: draw?.slot ?? null };
  return cached(`vault/${c.mint}`, 15_000, async () => ({
    pending: String(await pendingTax(c).catch(() => 0n)),
    balances: Object.fromEntries(await Promise.all(custody.map(async (k) => [k, String(await spendable(c, k).catch(() => 0n))]))),
    wallets: Object.fromEntries(custody.map((k) => [k, vaultKey(c.mint, k).publicKey.toBase58()])),
    nextClaim: c.alloc.vault?.template === "giveaway" ? await nextClaim(c) : 0,
    nextDraw: c.next_draw, drawSlot: draw?.slot ?? null,
  }));
}
app.get("/api/coins/:mint/wallet/:wallet", limit("wallet", 60, 60), run(async (req) => {
  if (!isAddress(req.params.wallet)) throw new Problem("That is not a Solana address.");
  const [o] = await q("select amount::text amount, paid::text paid from owed where mint=$1 and wallet=$2", [req.params.mint, req.params.wallet]);
  const [cl] = await q("select status from claims where mint=$1 and wallet=$2", [req.params.mint, req.params.wallet]);
  return { owed: o?.amount ?? "0", paid: o?.paid ?? "0", claimed: cl?.status ?? null };
}));
/** Lets anyone re-run a draw: same entrants and same block give the same winner. */
app.get("/api/coins/:mint/draws", run(async (req) => q("select id,slot::text,entrants,winner,created_at from draws where mint=$1 order by id desc limit 10", [req.params.mint])));

app.post("/api/launch/prepare", limit("launch", 12, 600), run(async (req) => {
  needChain();
  if (!(await checklist()).live) throw new Problem("Launches aren't open yet. The setup page shows what's left.", 503);
  return prepareLaunch(req.body);
}));
app.post("/api/launch/submit", limit("submit", 40, 600), run(async (req) => {
  needChain();
  const { id, index, tx, lastValidBlockHeight } = req.body ?? {};
  if (typeof id !== "string" || typeof tx !== "string" || tx.length > 2000) throw new Problem("Something is missing from that request.");
  return submitStep(id, Number(index), tx, Number(lastValidBlockHeight));
}));
app.post("/api/launch/lock", limit("lock", 12, 600), run(async (req) => { needChain(); return relock(String(req.body?.mint), String(req.body?.wallet)); }));
app.post("/api/launch/settle", limit("settle", 30, 60), run(async (req) => { needChain(); return { status: await settleLaunch(String(req.body?.mint)) }; }));

app.post("/api/trade", limit("trade", 60, 60), run(async (req) => {
  needChain();
  const { mint, wallet, side, amount, slippage } = req.body ?? {};
  const c = await find(mint);
  if (!isAddress(wallet)) throw new Problem("Connect a wallet first.");
  if (side !== "buy" && side !== "sell") throw new Problem("Choose buy or sell.");
  const raw = toRaw(String(amount ?? ""), side === "buy" ? c.quote_decimals : COIN_DECIMALS);
  if (raw <= 0n) throw new Problem("Enter an amount.");
  const slip = Number(slippage);
  if (!(slip > 0 && slip <= 50)) throw new Problem("Slippage must be between 0 and 50%.");
  const t = await trade(c, pk(wallet), side, raw, slip);
  const { tx } = await build(pk(wallet), t.ixs, 400_000);
  return { tx: Buffer.from(tx.serialize()).toString("base64"), out: t.out.toString() };
}));

app.post("/api/claim", limit("claim", 10, 60), run(async (req) => {
  needChain();
  const { mint, wallet, time, signature } = req.body ?? {};
  const c = await find(mint);
  if (c.alloc.vault?.template !== "giveaway" || !c.alloc.vaultBps) throw new Problem("This coin has no giveaway.");
  if (!isAddress(wallet) || Math.abs(Date.now() - Number(time)) > 120_000) throw new Problem("That signature has expired. Try again.");
  const msg = new TextEncoder().encode(`Claim from the $${c.symbol} giveaway\nCoin: ${c.mint}\nWallet: ${wallet}\nTime: ${time}`);
  let ok = false;
  try { ok = nacl.sign.detached.verify(msg, bs58.decode(String(signature)), bs58.decode(wallet)); } catch { /* not a signature */ }
  if (!ok) throw new Problem("That signature does not match the wallet.");
  return claim(c, wallet).catch((e) => { throw e instanceof Problem ? e : new Problem(e.logs ? explain(e) : e.message, 409); });
}));

app.post("/api/game/start", limit("play", 40, 60), run(async () => startRun()));
app.get("/api/game/scores", limit("scores", 60, 60), run(async () => cached("scores", 3000, boards)));
app.post("/api/game/score", limit("score", 20, 60), run(async (req) => { const r = await saveRun(req.body, req.ip); forget("scores"); return r; }));

app.get("/api/season", limit("season", 120, 60), run(async () => seasonState()));
app.post("/api/season/signin", limit("signin", 20, 60), run(async (req) => { if (config.masterSeed.length < 32) throw new Problem("Seasons aren't open yet.", 503); return signIn(req.body); }));

app.get("/i/:id", run(async (req, res) => {
  const [m] = await q("select mime,bytes from media where id=$1", [req.params.id]);
  if (!m) throw new Problem("No picture", 404);
  res.set({ "Content-Type": m.mime, "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*", "Content-Security-Policy": "default-src 'none'" }).end(Buffer.from(m.bytes));
}));
app.get("/m/:id", run(async (req, res) => {
  const [m] = await q("select body from meta where id=$1", [req.params.id]);
  if (!m) throw new Problem("No metadata", 404);
  res.set({ "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" }).json(m.body);
}));
app.use("/api", (_q, _r, n) => n(new Problem("Not found", 404)));

const dist = resolve("dist");
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  const html = readFileSync(resolve(dist, "index.html"), "utf8");
  // Pages that don't exist still get the site, which shows the game, but with an honest status.
  const real = /^\/(launch|vaults|season|setup|docs|play|coin\/[^/]+)?\/?$/;
  app.get(/.*/, (req, r) => void r.status(real.test(req.path) ? 200 : 404).type("html").send(html));
}
app.use((e: any, _q: Request, res: Response, _n: NextFunction) => {
  const known = e instanceof Problem, status = known ? e.status : e.type === "entity.too.large" ? 413 : 500;
  if (!known) console.error(e);
  res.status(status).json({ error: known ? e.message : status === 413 ? "That picture is too big." : e?.logs || /simulation/i.test(e?.message ?? "") ? explain(e) : "Something went wrong on our side. Try again." });
});

async function main() {
  await openDb();
  if (config.sample) { await seedSamples(); moveSamples(); }
  app.listen(config.port, () => console.log(`Flappy on ${config.siteUrl}${chainReady() ? "" : " (preview: launches are off, see /setup)"}`));
  if (config.databaseUrl && config.masterSeed.length >= 32) {
    const top = () => keepStocked().catch((e) => console.error("finder", e.message));
    void top(); setInterval(top, 60_000).unref();
    for (const s of ["SIGTERM", "SIGINT"] as const) process.once(s, () => { stopFinder(); process.exit(0); });
  }
  if (chainReady() && config.keeperOn) void startKeeper();
}
main().catch((e) => { console.error(e); process.exit(1); });
