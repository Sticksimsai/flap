/**
 * The season pot. Pump.fun pays each coin's Season share straight into one wallet. When a round ends, the best
 * scores from wallets that hold those coins split it. A payout is written down before it is sent, and nothing
 * else is paid until that one has settled, so a crash can't pay a round twice.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { SystemProgram } from "@solana/web3.js";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { chainReady, config } from "./config.js";
import { q } from "./db.js";
import { seasonKey, sessionSecret } from "./keys.js";
import { COIN_DECIMALS, WALLET_RENT, build, cached, coinAta, connection, forget, outcome, pk, push, sigOf } from "./chain.js";
import { AccountLayout } from "@solana/spl-token";
import { Problem } from "./launch.js";
import { PRIZES, placings, roundAt, seasonAt, type Entry } from "../shared/season.js";
import { isAddress } from "../shared/routes.js";

/** Kept back for rent and network fees. */
const RESERVE = 3_000_000n;
/** Below this the round pays nothing and the pot carries over. */
export const LEAST_POT = 50_000_000n;
const least = () => BigInt(Math.round(config.seasonMinSol * 1e9));
const host = () => new URL(config.siteUrl).host;

/* ---------- signing in ---------- */
export const signInText = (wallet: string, time: number) => `Play for the season pot on Flappy\nSite: ${host()}\nWallet: ${wallet}\nTime: ${time}\n\nThis only proves the wallet is yours. It can't move anything.`;
const mac = (s: string) => createHmac("sha256", sessionSecret()).update(s).digest("base64url");
export function signIn(body: any) {
  const { wallet, time, signature } = body ?? {};
  if (!isAddress(wallet) || !Number.isInteger(time) || Math.abs(Date.now() - time) > 120_000) throw new Problem("That signature has expired. Try again.");
  let ok = false;
  try { ok = nacl.sign.detached.verify(new TextEncoder().encode(signInText(wallet, time)), bs58.decode(String(signature)), bs58.decode(wallet)); } catch { /* not a signature */ }
  if (!ok) throw new Problem("That signature does not match the wallet.");
  const until = Date.now() + 7 * 86_400_000, what = `season.${wallet}.${until}`;
  return { token: `${wallet}.${until}.${mac(what)}`, until };
}
export function walletOf(token: unknown): string | null {
  if (config.masterSeed.length < 32) return null;
  const [wallet, until, sig, extra] = String(token ?? "").split(".");
  if (extra !== undefined || !isAddress(wallet) || !(Number(until) > Date.now()) || !sig) return null;
  const a = Buffer.from(sig), b = Buffer.from(mac(`season.${wallet}.${until}`));
  return a.length === b.length && timingSafeEqual(a, b) ? wallet : null;
}

/* ---------- holdings ---------- */
const feeders = () => cached("season-coins", 30_000, () => q("select mint,symbol,image,price from coins where status='live' and quote_mint='So11111111111111111111111111111111111111112' and alloc->'vault'->>'template'='season' and (alloc->>'vaultBps')::int > 0 order by mcap_usd desc nulls last limit 500"));
/** What each wallet's season coins are worth, in lamports, at the last price we read. */
export async function worth(wallets: string[]): Promise<Map<string, bigint>> {
  const coins = (await feeders()).filter((c) => c.price > 0), out = new Map(wallets.map((w) => [w, 0n]));
  const asks = wallets.flatMap((w) => coins.map((c) => ({ w, c })));
  for (let i = 0; i < asks.length; i += 100) {
    const part = asks.slice(i, i + 100), infos = await connection().getMultipleAccountsInfo(part.map((a) => coinAta(a.w, a.c.mint)));
    infos.forEach((info, n) => {
      if (!info || info.data.length < AccountLayout.span) return;
      const have = AccountLayout.decode(info.data.subarray(0, AccountLayout.span)).amount;
      out.set(part[n].w, out.get(part[n].w)! + BigInt(Math.floor((Number(have) / 10 ** COIN_DECIMALS) * part[n].c.price * 1e9)));
    });
  }
  return out;
}

/* ---------- scores ---------- */
/** Puts a checked score on this round's board. Only a wallet's best run counts. */
export async function enter(wallet: string, e: { name: string; score: number; coins: number; seed: number; flaps: number[]; ip: string }) {
  const { start, end } = roundAt(Date.now(), config.seasonHours);
  const held = chainReady() ? (await worth([wallet]).catch(() => null))?.get(wallet) ?? null : null;
  await q(`insert into entries(round,ends,wallet,name,score,coins,seed,flaps,ip,held) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    on conflict(round,wallet) do update set name=excluded.name, held=excluded.held,
      score=greatest(entries.score,excluded.score), at=case when excluded.score>entries.score then now() else entries.at end,
      coins=case when excluded.score>entries.score then excluded.coins else entries.coins end,
      seed=case when excluded.score>entries.score then excluded.seed else entries.seed end,
      flaps=case when excluded.score>entries.score then excluded.flaps else entries.flaps end`,
    [Math.floor(start / 1000), new Date(end), wallet, e.name, e.score, e.coins, e.seed, JSON.stringify(e.flaps), e.ip ? mac(`ip.${e.ip}`).slice(0, 16) : "", held?.toString() ?? null]);
  forget("season");
  const [{ ahead }] = await q("select count(*)::int ahead from entries a, entries me where me.round=$1 and me.wallet=$2 and a.round=me.round and (a.score>me.score or (a.score=me.score and a.at<me.at))", [Math.floor(start / 1000), wallet]);
  return { place: Number(ahead) + 1, holds: held === null ? null : held >= least(), need: config.seasonMinSol, ends: end };
}

const balance = async () => { const b = BigInt(await connection().getBalance(seasonKey().publicKey)) - RESERVE; return b > 0n ? b : 0n; };
export const seasonState = () => cached("season", 5_000, async () => {
  const now = Date.now(), { start, end } = roundAt(now, config.seasonHours), season = seasonAt(now), on = chainReady();
  const [board, rounds, earners, coins] = await Promise.all([
    q("select name,wallet,score,at,held::text held from entries where round=$1 order by score desc, at limit 20", [Math.floor(start / 1000)]),
    q("select round::int round,ends,pot::text pot,status,sig,winners from rounds where status in ('paid','sending') order by round desc limit 8"),
    q(`select w->>'wallet' wallet, sum((w->>'amount')::numeric)::text won, count(*)::int times, max((w->>'score')::int) best
       from rounds, jsonb_array_elements(winners) w where status='paid' and ends > $1 and ends <= $2 group by 1 order by sum((w->>'amount')::numeric) desc limit 10`, [new Date(season.start), new Date(season.end)]),
    feeders(),
  ]);
  return {
    host: host(), number: season.number, seasonEnds: season.end, start, end, hours: config.seasonHours, need: config.seasonMinSol, leastPot: LEAST_POT.toString(), prizes: PRIZES, paying: config.seasonOn,
    pot: on ? String(await balance().catch(() => 0n)) : config.sample ? "1840000000" : "0", wallet: config.masterSeed.length >= 32 ? seasonKey().publicKey.toBase58() : null,
    board, rounds, earners, coins: coins.map(({ price: _p, ...c }) => c),
  };
});

/* ---------- payouts ---------- */
async function finish(round: number, status: "paid" | "retry") {
  if (status === "paid") await q("update rounds set status='paid', settled_at=now() where round=$1 and status='sending'", [round]);
  else await q("delete from rounds where round=$1 and status='sending'", [round]);
  forget("season");
}
/** Pays the oldest finished round. Runs inside the keeper, which is the only process allowed to. */
export async function settleSeason() {
  const [open] = await q("select round, sig, last_height from rounds where status='sending' limit 1");
  if (open) {
    const o = await outcome(open.sig, Number(open.last_height));
    if (o !== "waiting") await finish(open.round, o === "confirmed" ? "paid" : "retry");
    return;
  }
  if (!config.seasonOn) return;
  // Balances can lag right after a payout, so the next one waits a minute.
  if ((await q("select 1 from rounds where settled_at > now() - interval '60 seconds' and status='paid' limit 1")).length) return;
  const [due] = await q("select round, max(ends) ends from entries where not exists(select 1 from rounds r where r.round=entries.round) group by round having max(ends) < now() - interval '1 minute' order by round limit 1");
  if (!due) return;
  const pot = await balance(), roll = () => q("insert into rounds(round,ends,pot,status,settled_at) values($1,$2,$3,'rolled',now()) on conflict do nothing", [due.round, due.ends, pot.toString()]);
  if (pot < LEAST_POT) return void (await roll());
  const rows = (await q("select wallet,score,ip from entries where round=$1 order by score desc, at limit 60", [due.round])).filter((r) => !config.seasonBlock.has(r.wallet));
  const has = await worth(rows.map((r) => r.wallet));
  const winners = placings(pot, rows.map((r): Entry => ({ wallet: r.wallet, score: r.score, ip: r.ip, held: has.get(r.wallet) ?? 0n })), least(), WALLET_RENT);
  if (!winners.length) return void (await roll());
  const from = seasonKey(), { tx, lastValidBlockHeight } = await build(from.publicKey, winners.map((w) => SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: pk(w.wallet), lamports: w.amount })), 30_000);
  tx.sign([from]);
  const sig = sigOf(tx);
  const [mine] = await q("insert into rounds(round,ends,pot,status,sig,last_height,winners) values($1,$2,$3,'sending',$4,$5,$6) on conflict do nothing returning round",
    [due.round, due.ends, pot.toString(), sig, lastValidBlockHeight, JSON.stringify(winners.map((w) => ({ ...w, amount: w.amount.toString() })))]);
  if (!mine) return;
  let r;
  try { r = await push(tx.serialize(), sig, lastValidBlockHeight); } catch (e) { await finish(due.round, "retry"); throw e; }
  if (r !== "waiting") await finish(due.round, r === "confirmed" ? "paid" : "retry");
}
