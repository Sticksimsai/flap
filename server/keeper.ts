/**
 * Runs the routes. Each minute, for every live coin:
 *   1. ask Pump.fun to pay out the tax it has collected (anyone may trigger this)
 *   2. let each route spend what landed in its vault wallet
 *
 * Every transfer is written to `receipts` before it is sent. A route with an
 * unsettled receipt waits, so a crash or a slow network cannot cause a second payout.
 */
import { Keypair, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createBurnCheckedInstruction } from "@solana/spl-token";
import { config } from "./config.js";
import { q, tx, takeKeeperLock } from "./db.js";
import { keeper, vaultKey } from "./keys.js";
import { pickWinner, shareOut } from "./payouts.js";
import { clearDrafts, settleLaunch } from "./launch.js";
import { settleSeason } from "./season.js";
import { ensureTable } from "./setup.js";
import {
  COIN_DECIMALS, TOKEN_2022_PROGRAM_ID, WALLET_RENT, ammSdk, amm, big, bn, build, coinAta, connection, dex, holders, isSol, market, outcome,
  payIx, pendingTax, pk, pump, push, quoteAta, sdk, sigOf, tokenBalance, trade, type Coin,
} from "./chain.js";
import type { RouteKind } from "../shared/routes.js";

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

/** SOL a vault keeps for rent and network fees. Routes that trade open token accounts, so they keep more. */
const RESERVE: Record<RouteKind, bigint> = { burn: 12_000_000n, liquidity: 16_000_000n, holders: 3_000_000n, vault: 3_000_000n };
/** Least worth acting on, about 0.01 SOL. Other pairs use a share of the curve instead. */
const MIN_SOL = 10_000_000n;

type Effect = { owed?: [string, string][]; claim?: string; draw?: { id: string; winner: string } };
type Send = { route: string; kind: string; amount: bigint; asset: "quote" | "coin" | "lp"; recipients?: number; note?: string; effect?: Effect };

async function settle(id: string, status: "confirmed" | "failed" | "expired") {
  await tx(async (d) => {
    const [r] = await d("update receipts set status=$2, settled_at=now() where id=$1 and status='pending' returning *", [id, status]);
    if (!r) return;
    const e: Effect = r.effect;
    if (status === "confirmed") {
      for (const [w, a] of e.owed ?? []) await d("update owed set amount=amount-$3::numeric, paid=paid+$3::numeric where mint=$1 and wallet=$2", [r.mint, w, a]);
      if (e.claim) await d("update claims set status='paid' where mint=$1 and wallet=$2", [r.mint, e.claim]);
      if (e.draw) {
        await d("update draws set winner=$2, receipt=$3 where id=$1", [e.draw.id, e.draw.winner, r.id]);
        await d("update coins set next_draw=null where mint=$1", [r.mint]);
      }
    } else if (e.claim) await d("delete from claims where mint=$1 and wallet=$2 and status='pending'", [r.mint, e.claim]);
  });
}

export async function send(c: Coin, payer: Keypair, signers: Keypair[], ixs: TransactionInstruction[], s: Send, units = 400_000) {
  const { tx: t, lastValidBlockHeight } = await build(payer.publicKey, ixs, units);
  const unique = new Map([payer, ...signers].map((k) => [k.publicKey.toBase58(), k]));
  t.sign([...unique.values()]);
  const sig = sigOf(t);
  const [r] = await q(
    "insert into receipts(mint,route,kind,amount,asset,recipients,note,sig,last_height,effect) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id",
    [c.mint, s.route, s.kind, s.amount.toString(), s.asset, s.recipients ?? 0, s.note ?? "", sig, lastValidBlockHeight, JSON.stringify(s.effect ?? {})]);
  let result;
  try { result = await push(t.serialize(), sig, lastValidBlockHeight); }
  catch (e) { await settle(r.id, "failed"); throw e; }
  if (result !== "waiting") await settle(r.id, result);
  if (result !== "confirmed") throw new Error(`${s.kind} ${result} ${sig}`);
  return sig;
}

/** Finishes whatever a restart or a slow network left hanging. */
export async function reconcile() {
  for (const r of await q("select id, sig, last_height from receipts where status='pending'")) {
    const o = await outcome(r.sig, Number(r.last_height));
    if (o !== "waiting") await settle(r.id, o);
  }
}
const busy = async (mint: string, route: string) =>
  (await q("select 1 from receipts where mint=$1 and route=$2 and status='pending' limit 1", [mint, route])).length > 0;
/** RPC nodes can lag a little; new money is only counted once recent payouts have settled everywhere. */
const settledFor = async (mint: string, route: string, seconds: number) =>
  (await q(`select 1 from receipts where mint=$1 and route=$2 and coalesce(settled_at,created_at) > now() - make_interval(secs => $3) limit 1`, [mint, route, seconds])).length === 0;

/** What a route can spend, after its reserve. */
export async function spendable(c: Coin, kind: RouteKind): Promise<bigint> {
  const owner = vaultKey(c.mint, kind).publicKey;
  if (!isSol(c.quote_mint)) return tokenBalance(quoteAta(owner.toBase58(), c));
  const b = BigInt(await connection().getBalance(owner)) - RESERVE[kind];
  return b > 0n ? b : 0n;
}
/** Vaults on token pairs earn no SOL, so the keeper covers their rent and fees. */
async function fuel(c: Coin, kind: RouteKind, need: bigint) {
  if (isSol(c.quote_mint)) return;
  const v = vaultKey(c.mint, kind).publicKey, have = BigInt(await connection().getBalance(v));
  if (have >= need / 2n) return;
  await send(c, keeper(), [], [SystemProgram.transfer({ fromPubkey: keeper().publicKey, toPubkey: v, lamports: need - have })],
    { route: kind, kind: "fuel", amount: 0n, asset: "quote", note: "Network fees, paid by the keeper" }, 20_000);
}

async function collect(c: Coin) {
  if (await busy(c.mint, "collect")) return;
  const amount = await pendingTax(c);
  const least = Math.min(...c.shares.map((s) => s.bps));
  if (isSol(c.quote_mint)) {
    // The smallest cut must be able to open a new wallet, or Solana rejects the whole payout.
    if (amount < MIN_SOL || (amount * BigInt(least)) / 10_000n < WALLET_RENT) return;
  } else {
    const m = await market(c);
    if (!m || amount === 0n || amount < m.quoteReserve / 5_000n) return;
  }
  const { instructions, sweepCount } = await sdk().buildDistributeCreatorFeesInstructions(pk(c.mint), {
    quoteMint: pk(c.quote_mint), quoteTokenProgram: pk(c.quote_program), payer: keeper().publicKey,
  });
  const s: Send = { route: "collect", kind: "collect", amount, asset: "quote", recipients: c.shares.length };
  try { await send(c, keeper(), [], instructions, s, 700_000); }
  catch (e: any) {
    if (!/too large/.test(e.message) || !sweepCount) throw e;
    await send(c, keeper(), [], instructions.slice(0, sweepCount), { ...s, kind: "sweep", recipients: 0 });
    await send(c, keeper(), [], instructions.slice(sweepCount), s, 600_000);
  }
}

/** Buys no more than 1% of the pool at a time, which keeps each buy cheap and not worth front-running. */
async function buyBack(c: Coin, kind: RouteKind, budget: bigint) {
  const m = await market(c);
  if (!m) return;
  const amount = budget < m.quoteReserve / 100n ? budget : m.quoteReserve / 100n;
  if (amount <= 0n || (isSol(c.quote_mint) && amount < MIN_SOL / 2n)) return;
  await fuel(c, kind, RESERVE[kind]);
  const v = vaultKey(c.mint, kind);
  const t = await trade(c, v.publicKey, "buy", amount, 3);
  await send(c, v, [], t.ixs, { route: kind, kind: "buy", amount, asset: "quote" }, 400_000);
}

async function burn(c: Coin) {
  const v = vaultKey(c.mint, "burn"), ata = coinAta(v.publicKey.toBase58(), c.mint);
  if ((await tokenBalance(ata)) === 0n) await buyBack(c, "burn", await spendable(c, "burn"));
  const have = await tokenBalance(ata);
  if (have > 0n)
    await send(c, v, [], [createBurnCheckedInstruction(ata, pk(c.mint), v.publicKey, have, COIN_DECIMALS, [], TOKEN_2022_PROGRAM_ID)],
      { route: "burn", kind: "burn", amount: have, asset: "coin" }, 60_000);
}

async function liquidity(c: Coin) {
  // Pump.fun's curve takes no outside liquidity, so the tax waits here until the coin has a pool.
  if (!c.graduated) return;
  const v = vaultKey(c.mint, "liquidity"), poolKey = pump.canonicalPumpPoolPdaWithQuote(pk(c.mint), pk(c.quote_mint));
  const quote = await spendable(c, "liquidity");
  const s = await ammSdk().liquiditySolanaState(poolKey, v.publicKey);
  const lp = await tokenBalance(s.userPoolTokenAccount);
  if (lp > 0n) {
    await send(c, v, [], [createBurnCheckedInstruction(s.userPoolTokenAccount, s.pool.lpMint, v.publicKey, lp, 9, [], TOKEN_2022_PROGRAM_ID)],
      { route: "liquidity", kind: "lock", amount: lp, asset: "lp", note: "Pool shares burned, so this liquidity can't be withdrawn" }, 60_000);
    return;
  }
  const base = await tokenBalance(coinAta(v.publicKey.toBase58(), c.mint));
  const poolBase = big(s.poolBaseTokenAccount.amount), poolQuote = big(s.poolQuoteTokenAccount.amount);
  const baseValue = poolBase > 0n ? (base * poolQuote) / poolBase : 0n;
  if (isSol(c.quote_mint) ? quote + baseValue < MIN_SOL : quote + baseValue < poolQuote / 5_000n) return;
  if (baseValue < (quote + baseValue) / 4n) return buyBack(c, "liquidity", quote / 2n);
  await fuel(c, "liquidity", RESERVE.liquidity);
  // 2% headroom on both sides, so the deposit still fits if the price moves a little.
  const side = (quote * 98n) / 100n, coins = (base * 98n) / 100n;
  const byQuote = amm.PUMP_AMM_SDK.depositAutocompleteBaseAndLpTokenFromQuote(s, bn(side), 1).lpToken;
  const byBase = amm.PUMP_AMM_SDK.depositAutocompleteQuoteAndLpTokenFromBase(s, bn(coins), 1).lpToken;
  const lpOut = byQuote.lt(byBase) ? byQuote : byBase;
  if (lpOut.isZero()) return;
  await send(c, v, [], await amm.PUMP_AMM_SDK.depositInstructions(s, lpOut, 1),
    { route: "liquidity", kind: "deposit", amount: (big(lpOut) * poolQuote) / big(s.pool.lpSupply), asset: "quote", note: "Matched with the same value in coins" }, 400_000);
}

const systemWallets = (c: Coin) => new Set([...(["burn", "holders", "liquidity", "vault"] as RouteKind[]).map((k) => vaultKey(c.mint, k).publicKey.toBase58()), keeper().publicKey.toBase58()]);
const rawCoins = (n: number | string) => BigInt(Math.floor(Number(n))) * 10n ** BigInt(COIN_DECIMALS);

async function payHolders(c: Coin) {
  const v = vaultKey(c.mint, "holders");
  if (await settledFor(c.mint, "holders", 45)) {
    const [{ sum }] = await q("select coalesce(sum(amount),0)::text sum from owed where mint=$1", [c.mint]);
    const fresh = (await spendable(c, "holders")) - BigInt(sum);
    const m = await market(c);
    if (isSol(c.quote_mint) ? fresh >= MIN_SOL : m && fresh > 0n && fresh >= m.quoteReserve / 5_000n) {
      const who = await holders(c.mint, rawCoins(c.alloc.minHold), systemWallets(c));
      await q("update coins set holders=$2 where mint=$1", [c.mint, who.size]);
      const parts = [...shareOut(fresh, who)];
      if (parts.length)
        await q(`insert into owed(mint,wallet,amount) select $1, w, a::numeric from unnest($2::text[], $3::text[]) as x(w,a)
                 on conflict(mint,wallet) do update set amount=owed.amount+excluded.amount`, [c.mint, parts.map((p) => p[0]), parts.map((p) => p[1].toString())]);
    }
  }
  // Small amounts build up until they are worth sending; the floor also clears rent for an empty wallet.
  const floor = isSol(c.quote_mint) ? 1_000_000n : 1n;
  const due = await q("select wallet, amount::text amount from owed where mint=$1 and amount >= $2::numeric order by amount desc limit 160", [c.mint, floor.toString()]);
  const token = !isSol(c.quote_mint), size = token ? 6 : 16;
  let ready = due;
  if (token && due.length) {
    ready = await payable(c, due, (d) => d.wallet);
    const total = ready.reduce((s, d) => s + BigInt(d.amount), 0n), mk = await market(c);
    if (!mk || total < mk.quoteReserve / 10_000n) return;
  }
  for (let i = 0; i < ready.length; i += size) {
    const part = ready.slice(i, i + size);
    const ixs = await Promise.all(part.map((d) => payIx(c, v.publicKey, d.wallet, BigInt(d.amount))));
    await send(c, token ? keeper() : v, [v], ixs, {
      route: "holders", kind: "pay", amount: part.reduce((s, d) => s + BigInt(d.amount), 0n), asset: "quote", recipients: part.length,
      effect: { owed: part.map((d) => [d.wallet, d.amount]) },
    }, 60_000 + part.length * (token ? 40_000 : 1_000));
  }
}

/** Drops wallets that have no account for the pair token, since a payout to them would fail. */
async function payable<T>(c: Coin, rows: T[], wallet: (r: T) => string): Promise<T[]> {
  if (isSol(c.quote_mint)) return rows;
  const open: boolean[] = [];
  for (let i = 0; i < rows.length; i += 100)
    for (const info of await connection().getMultipleAccountsInfo(rows.slice(i, i + 100).map((r) => quoteAta(wallet(r), c)))) open.push(info !== null);
  return rows.filter((_, i) => open[i]);
}

async function runDraw(c: Coin, row: Record<string, string>) {
  const now = Date.now(), later = new Date(now + Number(row.every) * 60_000);
  const wait = () => q("update coins set next_draw=$2 where mint=$1", [c.mint, later]);
  if (!c.next_draw) return void (await wait());
  if (now < new Date(c.next_draw).getTime()) return;
  const [open] = await q("select * from draws where mint=$1 and winner is null order by id desc limit 1", [c.mint]);
  const pot = await spendable(c, "vault");
  if (!open) {
    if (pot === 0n || (isSol(c.quote_mint) && pot < MIN_SOL)) return void (await wait());
    // Entrants are written down first, then a block that does not exist yet is named.
    // Nobody can see the hash and then change what they hold.
    const who = await payable(c, [...(await holders(c.mint, rawCoins(row.minHold), systemWallets(c)))], (r) => r[0]);
    if (!who.length) return void (await wait());
    const slot = await connection().getSlot("confirmed");
    await q("insert into draws(mint,slot,entrants) values($1,$2,$3)", [c.mint, slot + 150, JSON.stringify(Object.fromEntries(who.map(([w, a]) => [w, a.toString()])))]);
    return;
  }
  const target = Number(open.slot);
  if ((await connection().getSlot("finalized")) < target + 50) return;
  // Solana skips some slots. The first block at or after the named slot decides.
  const [at] = await connection().getBlocks(target, target + 50, "finalized");
  if (at === undefined) throw new Error(`no block after ${target}`);
  const block = await connection().getBlock(at, { maxSupportedTransactionVersion: 0, transactionDetails: "none", rewards: false, commitment: "finalized" });
  if (!block) throw new Error(`block ${at} is not available yet`);
  const pick = pickWinner(block.blockhash, c.mint, new Map(Object.entries(open.entrants as Record<string, string>).map(([w, a]) => [w, BigInt(a)])))!;
  const v = vaultKey(c.mint, "vault");
  await send(c, isSol(c.quote_mint) ? v : keeper(), [v], [await payIx(c, v.publicKey, pick.winner, pot)], {
    route: "vault", kind: "draw", amount: pot, asset: "quote", recipients: 1, effect: { draw: { id: String(open.id), winner: pick.winner } },
    note: `${pick.winner} won from ${pick.entrants} holders. Block ${at}, entrants ${pick.snapshot}`,
  }, 80_000);
}

async function timelock(c: Coin, row: Record<string, string>) {
  if (Date.now() / 1000 < Number(row.unlock)) return;
  const amount = await spendable(c, "vault");
  if (isSol(c.quote_mint) ? amount < MIN_SOL : amount === 0n) return;
  const v = vaultKey(c.mint, "vault"), payer = isSol(c.quote_mint) ? v : keeper();
  const ixs = isSol(c.quote_mint) ? [] : [createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, quoteAta(row.wallet, c), pk(row.wallet), pk(c.quote_mint), pk(c.quote_program))];
  await send(c, payer, [v], [...ixs, await payIx(c, v.publicKey, row.wallet, amount)], { route: "vault", kind: "release", amount, asset: "quote", recipients: 1 }, 120_000);
}

const running = new Map<string, Promise<unknown>>();
/** One job at a time per coin and route, so a claim and the keeper never spend the same balance. */
export function alone<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (running.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  running.set(key, next);
  const done = () => { if (running.get(key) === next) running.delete(key); };
  next.then(done, done);
  return next;
}

export async function runRoute(c: Coin, kind: RouteKind) {
  if (await busy(c.mint, kind)) return;
  if (kind === "burn") return burn(c);
  if (kind === "liquidity") return liquidity(c);
  if (kind === "holders") return payHolders(c);
  const vault = c.alloc.vault;
  if (vault?.template === "draw") return runDraw(c, vault.rows[0]);
  if (vault?.template === "timelock") return timelock(c, vault.rows[0]);
}

/** Pays one giveaway claim. The caller has already proved it owns `wallet`. */
export const claim = (c: Coin, wallet: string) =>
  alone(`${c.mint}/vault`, async () => {
    const row = c.alloc.vault.rows[0];
    if (await busy(c.mint, "vault")) throw new Error("A claim is still going through. Try again in a moment.");
    const next = await nextClaim(c);
    if (Date.now() < next) throw new Error("Someone just claimed. Wait for the timer.");
    if ((await tokenBalance(coinAta(wallet, c.mint))) < rawCoins(row.minHold)) throw new Error(`Hold at least ${Number(row.minHold).toLocaleString("en")} $${c.symbol} to claim.`);
    if (!isSol(c.quote_mint) && !(await connection().getAccountInfo(quoteAta(wallet, c)))) throw new Error(`Your wallet has no ${c.quote_symbol} account yet. Receive any ${c.quote_symbol} first.`);
    const most = rawAmount(row.maxReward, c.quote_decimals), have = await spendable(c, "vault");
    const amount = have < most ? have : most;
    if (amount === 0n || (isSol(c.quote_mint) && amount < WALLET_RENT)) throw new Error("The vault is empty. It refills as people trade.");
    if (!(await q("insert into claims(mint,wallet) values($1,$2) on conflict do nothing returning wallet", [c.mint, wallet])).length) throw new Error("This wallet has already claimed.");
    const v = vaultKey(c.mint, "vault");
    let ixs;
    try { ixs = [await payIx(c, v.publicKey, wallet, amount)]; } catch (e) { await q("delete from claims where mint=$1 and wallet=$2", [c.mint, wallet]); throw e; }
    try {
      return { sig: await send(c, isSol(c.quote_mint) ? v : keeper(), [v], ixs, { route: "vault", kind: "claim", amount, asset: "quote", recipients: 1, effect: { claim: wallet }, note: wallet }, 80_000), amount: amount.toString() };
    } catch (e) {
      // If no receipt was written, nothing was sent and the wallet can try again.
      if (!(await q("select 1 from receipts where mint=$1 and effect->>'claim'=$2", [c.mint, wallet])).length) await q("delete from claims where mint=$1 and wallet=$2", [c.mint, wallet]);
      throw e;
    }
  });
export async function nextClaim(c: Coin): Promise<number> {
  const [r] = await q("select max(at) at from claims where mint=$1", [c.mint]);
  return r?.at ? new Date(r.at).getTime() + Number(c.alloc.vault.rows[0].cooldown) * 60_000 : 0;
}
export const rawAmount = (s: string, decimals: number) => {
  const [a, b = ""] = Number(s).toFixed(decimals).split(".");
  return BigInt(a + b);
};

async function refresh(coins: Coin[]) {
  const info = await dex(coins.map((c) => c.mint));
  const quotes = await dex([...new Set(coins.map((c) => c.quote_mint))]);
  const t = Math.floor(Date.now() / 60_000) * 60;
  for (const c of coins) {
    try {
      const m = await market(c);
      if (!m) continue;
      const d = info.get(c.mint), usd = quotes.get(c.quote_mint)?.priceUsd;
      await q("update coins set price=$2,mcap=$3,mcap_usd=$4,progress=$5,graduated=$6,volume_24h=$7,change_24h=$8 where mint=$1",
        [c.mint, m.price, m.mcap, usd ? m.mcap * usd : null, m.progress, m.graduated, d?.volume ?? null, d?.change ?? null]);
      c.graduated = m.graduated;
      await q("insert into prices values($1,$2,$3) on conflict(mint,t) do update set price=excluded.price", [c.mint, t, m.price]);
    } catch (e: any) { log("price", c.symbol, e.message); }
  }
}

export async function tick() {
  await reconcile();
  for (const c of await q("select mint from coins where status in ('draft','unlocked') and not sample and created_at > now() - interval '2 days'"))
    await settleLaunch(c.mint).catch((e) => log("settle", c.mint, e.message));
  await clearDrafts();
  await ensureTable().catch((e) => log("lookup table", e.message));

  await settleSeason().catch((e) => log("season", e.message));

  const coins = (await q("select * from coins where status='live' and not sample order by launched_at desc")) as Coin[];
  if (!coins.length) return;
  await refresh(coins);
  for (const c of coins) {
    const jobs: [string, () => Promise<unknown>][] = [["collect", () => collect(c)]];
    for (const k of new Set(c.shares.map((s) => s.route)))
      if (k === "burn" || k === "holders" || k === "liquidity" || k === "vault") jobs.push([k, () => alone(`${c.mint}/${k}`, () => runRoute(c, k))]);
    for (const [name, job] of jobs) await job().catch((e) => log(name, c.symbol, e.message));
  }
}

export async function startKeeper() {
  if (!(await takeKeeperLock())) { setTimeout(startKeeper, 30_000); return; }
  log("keeper", keeper().publicKey.toBase58());
  const loop = async () => {
    try { await tick(); } catch (e: any) { log("tick", e.message); }
    setTimeout(loop, config.keeperEvery);
  };
  void loop();
}
