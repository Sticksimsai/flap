import { Keypair } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { q } from "./db.js";
import { toShareholders, type Allocation } from "../shared/routes.js";

/** Made-up coins for looking at the design locally. Never runs in production. */
const addr = (s: string) => Keypair.fromSeed(createHash("sha256").update(s).digest()).publicKey.toBase58();
const SOL = "So11111111111111111111111111111111111111112";
const A = (p: Partial<Allocation>): Allocation => ({ wallet: addr("creator"), walletBps: 0, burnBps: 0, holdersBps: 0, liquidityBps: 0, vaultBps: 0, minHold: 100000, vault: null, ...p });
const art = (bg: string, fg: string, path: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/><g fill="${fg}">${path}</g></svg>`);
const COINS: [string, string, string, number | null, Allocation, number, number, number, Buffer][] = [
  ["Sample Kettle", "KETTLE", "SOL", null, A({ walletBps: 2000, burnBps: 3000, holdersBps: 5000 }), 1412, 0.71, 22.4, art("#ffd84a", "#13203a", '<path d="M18 26h26v18a8 8 0 0 1-8 8H26a8 8 0 0 1-8-8zM22 20h18v4H22zM29 14h4v5h-4zM44 28l8-5v6l-8 9z"/>')],
  ["Sample Lighthouse", "BEAM", "SOL", null, A({ holdersBps: 4000, liquidityBps: 2000, vaultBps: 4000, vault: { template: "draw", rows: [{ every: "1440", minHold: "100000" }] } }), 5230, 1, -6.1, art("#ff8fb1", "#13203a", '<path d="M26 22h12l5 32H21zM25 14h14v6H25zM10 12l13 4v2l-13 4zM54 12l-13 4v2l13 4z"/>')],
  ["Sample Pigeon", "COO", "USDC", null, A({ walletBps: 5000, vaultBps: 5000, vault: { template: "giveaway", rows: [{ maxReward: "2", cooldown: "10", minHold: "100000" }] } }), 21400, 0.34, 3.8, art("#8fd0f2", "#13203a", '<circle cx="24" cy="24" r="9"/><path d="M20 30c0 14 10 20 22 20h12L40 34 32 26zM10 24l7-3v6z"/>')],
  ["Sample Brick", "BRICK", "SOL", null, A({ burnBps: 10000 }), 640, 0.12, -14.2, art("#9fe3b0", "#13203a", '<path d="M8 16h22v10H8zM34 16h22v10H34zM8 30h10v10H8zM22 30h22v10H22zM48 30h8v10h-8zM8 44h22v10H8zM34 44h22v10H34z"/>')],
  ["Sample Toad", "TOAD", "SOL", null, A({ walletBps: 1000, liquidityBps: 4000, holdersBps: 5000 }), 3120, 1, 41.7, art("#7be08d", "#0b2114", '<path d="M14 22a7 7 0 0 1 14 0h8a7 7 0 0 1 14 0v14c0 8-8 14-18 14S14 44 14 36z"/><path fill="#7be08d" d="M22 38h20v3H22z"/>')],
  ["Sample Radio", "STATIC", "SOL", null, A({ burnBps: 2500, vaultBps: 7500, vault: { template: "timelock", rows: [{ wallet: addr("lock"), unlock: String(Math.floor(Date.now() / 1000) + 9 * 86400) }] } }), 890, 0.22, 12.9, art("#f2f2ee", "#111", '<path d="M10 24h44v26H10zM18 12l26 10-1 3-26-10z"/><circle cx="24" cy="37" r="8" fill="#f2f2ee"/><path fill="#f2f2ee" d="M38 30h11v3H38zM38 36h11v3H38zM38 42h11v3H38z"/>')],
  ["Sample Moth", "MOTH", "USDC", null, A({ holdersBps: 7000, burnBps: 3000 }), 64800, 0.83, -2.4, art("#5a4bd6", "#f3e9ff", '<path d="M30 18h4v32h-4zM28 24 10 14v20l18 6zM36 24l18-10v20l-18 6zM28 40l-10 10 10 0zM36 40l10 10-10 0z"/>')],
  ["Sample Anvil", "CLANG", "SOL", null, A({ walletBps: 3000, vaultBps: 7000, vault: { template: "split", rows: [{ wallet: addr("s1"), share: "60" }, { wallet: addr("s2"), share: "40" }] } }), 455, 0.08, 6.2, art("#ff9a3d", "#1a1208", '<path d="M8 20h48v6c-8 0-14 4-16 10v6h8v8H16v-8h8v-6C22 32 16 28 8 26z"/>')],
];
export async function seedSamples() {
  for (const [i, [name, symbol, quote, tax, alloc, mcap, progress, change, img]] of COINS.entries()) {
    const mint = addr(`sample/${symbol}`), id = `sample${i}`, dec = quote === "SOL" ? 9 : 6, unit = 10 ** dec;
    if ((await q("select 1 from coins where mint=$1", [mint])).length) continue;
    const shares = toShareholders(alloc, (k) => addr(`${symbol}/${k}`));
    await q("insert into media values($1,'image/svg+xml',$2) on conflict do nothing", [id, img]);
    await q(`insert into coins(mint,launch_id,status,name,symbol,description,image,uri,creator,quote_mint,quote_symbol,quote_decimals,quote_program,tax_bps,alloc,shares,sample,graduated,price,mcap,mcap_usd,progress,volume_24h,change_24h,holders,launched_at,next_draw)
      values($1,$2,'live',$3,$4,'A made-up coin, here to show the page.',$5,'',$6,$7,$8,$9,'',$10,$11,$12,true,$13,$14,$15,$16,$17,$18,$19,$20,now()-make_interval(hours=>$21),now()+interval '5 hours')`,
      [mint, id, name, symbol, `/i/${id}`, addr("creator"), quote === "SOL" ? SOL : "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", quote, dec, tax, JSON.stringify(alloc), JSON.stringify(shares), progress === 1, mcap / 1e9, mcap, quote === "SOL" ? mcap * 150 : mcap, progress, mcap * 40, change, 180 + i * 97, 5 + i * 19]);
    const now = Math.floor(Date.now() / 60000) * 60, walk = [1];
    for (let k = 1; k <= 400; k++) walk.push(walk[k - 1] * (1 + Math.sin(k / 23 + i) * 0.006 + (((k * 7919 + i * 31) % 13) - 5.6) * 0.0016));
    for (const [k, w] of walk.entries()) await q("insert into prices values($1,$2,$3)", [mint, now - (400 - k) * 60, ((mcap / 1e9) * w) / walk[400]]);
    const put = (route: string, kind: string, amount: number, asset: string, n: number, m: number, note = "") =>
      q("insert into receipts(mint,route,kind,amount,asset,recipients,note,status,created_at,settled_at) values($1,$2,$3,$4,$5,$6,$7,'confirmed',now()-make_interval(mins=>$8),now())", [mint, route, kind, Math.floor(amount).toString(), asset, n, note, m]);
    for (let r = 5; r >= 0; r--) {
      const t = (0.9 + r * 0.13) * unit * (quote === "SOL" ? 1 : 140);
      await put("collect", "collect", t, "quote", shares.length, r * 47 + 9);
      if (alloc.burnBps) { await put("burn", "buy", t * alloc.burnBps / 1e4, "quote", 0, r * 47 + 7); await put("burn", "burn", 3.1e11 + r * 4e10, "coin", 0, r * 47 + 6); }
      if (alloc.holdersBps) await put("holders", "pay", t * alloc.holdersBps / 1e4, "quote", 16, r * 47 + 5);
      if (alloc.vault?.template === "giveaway") await put("vault", "claim", 2 * unit, "quote", 1, r * 47 + 3, addr(`claimer${r}`));
      if (alloc.vault?.template === "draw" && r % 3 === 0) await put("vault", "draw", 2.2 * unit, "quote", 1, r * 47 + 3, `${addr(`w${r}`)} won from 214 holders. Block 38811${r}204, entrants 9f3c21ab77de01${r}4`);
    }
  }
}
/** Keeps the sample board moving: a payout and a small price move every few seconds. */
export function moveSamples() {
  setInterval(async () => {
    const all = await q("select * from coins where sample"), c = all[Math.floor(Math.random() * all.length)];
    if (!c) return;
    const unit = 10 ** c.quote_decimals * (c.quote_symbol === "SOL" ? 1 : 140), routes = c.shares.map((s: any) => s.route).filter((r: string) => r !== "wallet");
    const route = routes[Math.floor(Math.random() * routes.length)] ?? "collect", kind = route === "burn" ? "burn" : route === "holders" ? "pay" : route === "liquidity" ? "deposit" : route === "vault" && c.alloc.vault.template === "giveaway" ? "claim" : "collect";
    const amount = kind === "burn" ? (0.8 + Math.random() * 4) * 1e11 : (0.05 + Math.random() * 0.6) * unit;
    await q("insert into receipts(mint,route,kind,amount,asset,recipients,status,settled_at) values($1,$2,$3,$4,$5,$6,'confirmed',now())", [c.mint, kind === "collect" ? "collect" : route, kind, Math.floor(amount).toString(), kind === "burn" ? "coin" : "quote", kind === "pay" ? 16 : 1]);
    const k = 1 + (Math.random() - 0.46) * 0.05;
    await q("update coins set price=price*$2, mcap=mcap*$2, mcap_usd=mcap_usd*$2, change_24h=change_24h+$3 where mint=$1", [c.mint, k, (k - 1) * 100]);
    await q("insert into prices select mint, floor(extract(epoch from now())/60)*60, price from coins where mint=$1 on conflict(mint,t) do update set price=excluded.price", [c.mint]);
  }, 4000);
}
