import { randomUUID } from "node:crypto";
import { Keypair, VersionedTransaction, type PublicKey } from "@solana/web3.js";
import { config, platformFee, platformProblem } from "./config.js";
import { q, tx as dbTx } from "./db.js";
import { keeper, mintKey, routeWallet, vaultKey } from "./keys.js";
import { mintSigner, stock, takeMint } from "./vanity.js";
import { checkAllocation, isAddress, lowestTax, platformShare, toShareholders, type Allocation, type Shareholder } from "../shared/routes.js";
import {
  NATIVE_MINT, TOKEN_2022_PROGRAM_ID, amm, big, bn, connection, feeConfig, global, isSol, lookupTable, pack, pairs, pk, pump, push, resolvePair,
  sdk, sigOf, tokenBalance, quoteAta, type Pair,
} from "./chain.js";

export class Problem extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export type LaunchInput = {
  wallet: string; name: string; symbol: string; description: string; image: string;
  links: { x?: string; telegram?: string; website?: string };
  pair: string; taxPercent: number | null; allocation: Allocation; buy: string;
};

const IMAGE = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]+)$/;
/** Checks the bytes, so a renamed file cannot be served as a picture. */
function readImage(dataUrl: string) {
  const m = IMAGE.exec(dataUrl);
  if (!m) throw new Problem("Add a picture: PNG, JPG, GIF or WebP.");
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length > 4_000_000) throw new Problem("That picture is over 4 MB. Use a smaller one.");
  const hex = bytes.subarray(0, 12).toString("latin1");
  const real = hex.startsWith("\x89PNG") ? "image/png" : hex.startsWith("\xff\xd8\xff") ? "image/jpeg"
    : hex.startsWith("GIF8") ? "image/gif" : hex.startsWith("RIFF") && hex.slice(8) === "WEBP" ? "image/webp" : "";
  if (!real) throw new Problem("That file is not a picture we can read.");
  return { mime: real, bytes };
}
const link = (s: string | undefined, hosts?: string[]) => {
  if (!s?.trim()) return undefined;
  let u: URL;
  try { u = new URL(s.trim()); } catch { throw new Problem(`"${s}" is not a full link. Start it with https://`); }
  if (u.protocol !== "https:") throw new Problem("Links must start with https://");
  if (hosts && !hosts.includes(u.hostname.replace(/^www\./, ""))) throw new Problem(`Use a ${hosts[0]} link there.`);
  return u.toString();
};
/** "1.5" with 9 decimals -> 1500000000n, without going through floats. */
export function toRaw(s: string, decimals: number): bigint {
  const m = /^(\d{1,15})(?:\.(\d*))?$/.exec(s.trim() || "0");
  if (!m) throw new Problem("Enter the amount as a number.");
  return BigInt(m[1] + (m[2] ?? "").slice(0, decimals).padEnd(decimals, "0"));
}

type Parts = { mint: PublicKey; user: PublicKey; name: string; symbol: string; uri: string; pair: Pair; pumpQuote?: pump.PumpQuoteAccounts; taxBps: number | null; shares: Shareholder[] };
/** Create the coin, opt it into fee sharing, then write the split. The last step can only ever happen once. */
async function launchIxs({ mint, user, name, symbol, uri, pair, pumpQuote, taxBps, shares }: Parts) {
  const quote = pk(pair.mint), quoteTokenProgram = pk(pair.program);
  return [
    await pump.PUMP_SDK.createV2Instruction({
      mint, name, symbol, uri, creator: user, user, mayhemMode: false,
      quoteMint: isSol(pair.mint) ? undefined : quote, quoteTokenProgram, creatorFeeBps: taxBps == null ? undefined : bn(taxBps), pumpQuote,
    }),
    await pump.PUMP_SDK.createFeeSharingConfig({ creator: user, mint, pool: null }),
    await pump.PUMP_SDK.updateFeeSharesV2({
      authority: user, mint, currentShareholders: [user], newShareholders: shares.map((s) => ({ address: pk(s.address), shareBps: s.bps })),
      quoteMint: isSol(pair.mint) ? NATIVE_MINT : quote, quoteTokenProgram,
    }),
  ] as const;
}
const cut = (taxBps: number | null) => ({ wallet: config.platformWallet, bps: platformShare(taxBps, platformFee()) });
/** Runs a full five-route launch through Solana's simulator with the keeper as creator. Nothing is sent or spent. */
export async function rehearse(): Promise<{ ok: boolean; note: string }> {
  const me = keeper().publicKey, mint = Keypair.generate().publicKey;
  const pair = (await pairs()).find((p) => p.kind === "sol")!;
  const allocation: Allocation = { wallet: me.toBase58(), walletBps: 2000, burnBps: 2000, holdersBps: 2000, liquidityBps: 2000, vaultBps: 2000, minHold: 1, vault: { template: "giveaway", rows: [{}] } };
  const shares = toShareholders(allocation, (k) => vaultKey(mint.toBase58(), k).publicKey.toBase58(), cut(null));
  const ixs = await launchIxs({ mint, user: me, name: "Rehearsal", symbol: "TEST", uri: `${config.siteUrl}/m/test`, pair, taxBps: null, shares });
  const t = pack(me, [...ixs], (await connection().getLatestBlockhash()).blockhash, await lookupTable(), 900_000);
  if (!t) return { ok: false, note: "It doesn't fit in one transaction until the lookup table is made." };
  const r = (await connection().simulateTransaction(t, { sigVerify: false, replaceRecentBlockhash: true })).value;
  return r.err ? { ok: false, note: explain({ message: JSON.stringify(r.err), logs: r.logs }) } : { ok: true, note: `Solana accepted a full launch in simulation, using ${Math.round((r.unitsConsumed ?? 0) / 1000)}k compute units.` };
}

export async function prepareLaunch(input: LaunchInput) {
  if (!isAddress(input.wallet)) throw new Problem("Connect a wallet first.");
  const name = input.name?.trim(), symbol = input.symbol?.trim().replace(/^\$/, "");
  if (!name || Buffer.byteLength(name) > 32) throw new Problem("Give the coin a name of up to 32 characters.");
  if (!symbol || Buffer.byteLength(symbol) > 13) throw new Problem("Give the coin a ticker of up to 13 characters.");
  const description = (input.description ?? "").trim().slice(0, 1000);
  const links = { x: link(input.links?.x, ["x.com", "twitter.com"]), telegram: link(input.links?.telegram, ["t.me"]), website: link(input.links?.website) };
  const wrong = platformProblem();
  if (wrong) throw new Problem("Launches are paused while a setting is fixed.", 503);
  const bad = checkAllocation(input.allocation);
  if (bad) throw new Problem(bad);
  const picture = readImage(input.image);

  const { pair, resolved } = await resolvePair(input.pair).catch((e) => { throw new Problem(`Pump.fun will not pair with that token: ${e.message}`); });
  if (input.allocation.vaultBps > 0 && input.allocation.vault?.template === "season" && pair.kind !== "sol") throw new Problem("The Season vault only works on SOL pairs for now.");
  const g = await global();
  let taxBps: number | null = null;
  if (pair.kind === "custom") {
    if (input.taxPercent == null) throw new Problem("Set a tax rate for this pair.");
    taxBps = Math.round(input.taxPercent * 100);
    const max = Number(g.maxConfigurableCreatorFeeBps.toString());
    if (!g.creatorFeeConfigurable) throw new Problem("Pump.fun has custom tax rates switched off right now.");
    // Never ask for more than Pump.fun allows, even if that leaves only one rate.
    const min = Math.min(max, lowestTax(platformFee()));
    if (!(taxBps >= min && taxBps <= max)) throw new Problem(min >= max ? `The tax on this pair has to be ${max / 100}%.` : `Set a tax from ${min / 100}% to ${max / 100}% on this pair.`);
  }

  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  // An address ending in "flappy" when one is ready, otherwise an ordinary one so nobody has to wait.
  const ready = await takeMint(id), mint = ready ? pk(ready) : mintKey(id).publicKey;
  const user = pk(input.wallet), quote = pk(pair.mint), quoteProgram = pk(pair.program);
  let shares: Shareholder[];
  try {
    shares = toShareholders(input.allocation, routeWallet(mint.toBase58(), input.allocation.vault?.template),
      cut(taxBps));
  } catch (e: any) { throw new Problem(e.message); }

  const uri = `${config.siteUrl}/m/${id}`;
  if (uri.length > 200) throw new Problem("SITE_URL is too long", 500);
  const image = `${config.siteUrl}/i/${id}`;

  const feeBps = taxBps == null ? undefined : bn(taxBps);
  const [create, share, lock] = await launchIxs({ mint, user, name, symbol, uri, pair, pumpQuote: resolved.pumpQuote?.accounts, taxBps, shares });

  const [{ blockhash, lastValidBlockHeight }, table] = await Promise.all([connection().getLatestBlockhash(), lookupTable()]);
  const steps: { label: string; tx: VersionedTransaction }[] = [];
  const both = pack(user, [create, share, lock], blockhash, table, 900_000);
  if (both) steps.push({ label: "Create the coin and lock its tax", tx: both });
  else {
    const a = pack(user, [create], blockhash, table, 500_000), b = pack(user, [share, lock], blockhash, table, 500_000);
    if (!a || !b) throw new Problem("That launch is too big for a Solana transaction. Use fewer wallets in the split.");
    steps.push({ label: "Create the coin", tx: a }, { label: "Lock its tax", tx: b });
  }

  const spend = toRaw(input.buy || "0", pair.decimals);
  if (spend > 0n) {
    if (!isSol(pair.mint) && (await tokenBalance(quoteAta(input.wallet, { quote_mint: pair.mint, quote_program: pair.program }))) < spend)
      throw new Problem(`Your wallet does not hold enough ${pair.symbol} for that first buy.`);
    const f = await feeConfig(), control = await sdk().fetchQuoteControl(), qm = isSol(pair.mint) ? NATIVE_MINT : quote;
    const fresh = pump.newBondingCurve(g, qm, control, feeBps, false, resolved.pumpQuote?.curve);
    const amount = pump.getBuyTokenAmountFromSolAmount({
      global: g, feeConfig: f, mintSupply: null, bondingCurve: null, amount: bn(spend), quoteMint: qm, quoteControl: control,
      creatorFeeBps: feeBps, pumpQuote: resolved.pumpQuote?.curve, quoteTransferFee: isSol(pair.mint) ? null : await sdk().fetchQuoteTransferFee(quote),
    });
    const ixs = await pump.PUMP_SDK.buyExactQuoteInV3Instructions({
      bondingCurve: fresh, associatedUserAccountInfo: null, mint, user, amount, quoteAmount: bn(spend), slippage: 15,
      quoteTokenProgram: quoteProgram, buybackFeeRecipient: g.buybackFeeRecipients[0],
    });
    const t = pack(user, ixs, blockhash, table, 400_000);
    if (!t) throw new Problem("The first buy does not fit in a transaction.", 500);
    steps.push({ label: "Your first buy", tx: t });
  }

  await dbTx(async (d) => {
    await d("insert into media values($1,$2,$3)", [id, picture.mime, picture.bytes]);
    await d("insert into meta values($1,$2)", [id, JSON.stringify({
      name, symbol, description, image, showName: true, createdOn: config.siteUrl, external_url: `${config.siteUrl}/coin/${mint}`,
      twitter: links.x, telegram: links.telegram, website: links.website ?? `${config.siteUrl}/coin/${mint}`,
    })]);
    await d(`insert into coins(mint,launch_id,name,symbol,description,image,links,uri,creator,quote_mint,quote_symbol,quote_decimals,quote_program,tax_bps,alloc,shares)
             values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [mint.toBase58(), id, name, symbol, description, `/i/${id}`, JSON.stringify(links), uri, input.wallet, pair.mint, pair.symbol, pair.decimals, pair.program, taxBps, JSON.stringify(input.allocation), JSON.stringify(shares)]);
  });
  return {
    id, mint: mint.toBase58(), shares, lastValidBlockHeight, oneStep: Boolean(both), vanity: Boolean(ready),
    steps: steps.map((s) => ({ label: s.label, tx: Buffer.from(s.tx.serialize()).toString("base64") })),
  };
}

/** Compares what is on chain with what the creator was shown. The chain wins. */
export async function readLock(mint: string, expected: Shareholder[]): Promise<"locked" | "open" | "different" | "missing"> {
  const info = await connection().getAccountInfo(pump.feeSharingConfigPda(pk(mint)));
  if (!info) return (await connection().getAccountInfo(pump.bondingCurvePda(pk(mint)))) ? "open" : "missing";
  const cfg = pump.PUMP_SDK.decodeSharingConfig(info);
  const key = (rows: { a: string; b: number }[]) => rows.map((r) => `${r.a}:${r.b}`).sort().join();
  const same = key(cfg.shareholders.map((s) => ({ a: s.address.toBase58(), b: s.shareBps }))) === key(expected.map((s) => ({ a: s.address, b: s.bps })));
  return same ? (cfg.adminRevoked ? "locked" : "open") : cfg.adminRevoked ? "different" : "open";
}
/** Settles a coin's status from chain state. Safe to call at any time. */
export async function settleLaunch(mint: string): Promise<string> {
  const [c] = await q("select * from coins where mint=$1", [mint]);
  if (!c) throw new Problem("No such coin", 404);
  if (c.status === "live" || c.sample) return c.status;
  const lock = await readLock(mint, c.shares);
  const status = lock === "locked" ? "live" : lock === "different" ? "rejected" : lock === "open" ? "unlocked" : "draft";
  await q("update coins set status=$2, launched_at=case when $2 in ('live','unlocked') then coalesce(launched_at,now()) else launched_at end where mint=$1", [mint, status]);
  return status;
}

export async function submitStep(id: string, index: number, signed: string, lastHeight: number) {
  const [c] = await q("select * from coins where launch_id=$1", [id]);
  if (!c) throw new Problem("This launch has expired. Start again.", 404);
  let t: VersionedTransaction;
  try { t = VersionedTransaction.deserialize(Buffer.from(signed, "base64")); } catch { throw new Problem("The wallet returned something we could not read."); }
  if (t.message.staticAccountKeys[0].toBase58() !== c.creator) throw new Problem("Sign with the wallet you started with.");
  if (!t.message.staticAccountKeys.some((k) => k.toBase58() === c.mint) && index === 0) throw new Problem("That is not this launch.");
  const signers = t.message.staticAccountKeys.slice(0, t.message.header.numRequiredSignatures).map((k) => k.toBase58());
  if (signers.includes(c.mint)) {
    const m = await mintSigner(c.mint);
    if (m) t.addSignature(m.publicKey, m.sign(t.message.serialize()));
    else t.sign([mintKey(id)]);
  }
  const sig = sigOf(t);
  let result;
  try { result = await push(t.serialize(), sig, lastHeight); } catch (e) { throw new Problem(explain(e)); }
  if (index === 0) await q("update coins set create_sig=$2 where mint=$1", [c.mint, sig]);
  const status = await settleLaunch(c.mint);
  if (result === "failed") throw new Problem(`Solana rejected that step. See ${sig} on an explorer.`);
  if (result === "expired") throw new Problem("Solana did not pick the transaction up in time. Nothing was charged for it. Try again.");
  return { sig, result, status };
}

/** Rebuilds the lock transaction for a coin whose second step never landed. */
export async function relock(mint: string, wallet: string) {
  const [c] = await q("select * from coins where mint=$1", [mint]);
  if (!c || c.creator !== wallet) throw new Problem("Only the wallet that launched the coin can lock its tax.", 403);
  if ((await settleLaunch(mint)) !== "unlocked") throw new Problem("This coin does not need locking.");
  const user = pk(wallet), m = pk(mint), program = pk(c.quote_program), quote = pk(c.quote_mint);
  const curve = await sdk().fetchBondingCurve(m);
  const poolKey = pump.canonicalPumpPoolPdaWithQuote(m, quote), hasPool = curve.complete && Boolean(await connection().getAccountInfo(poolKey));
  if (curve.complete && !hasPool) throw new Problem("This coin is moving to PumpSwap. Try again in a minute.");
  const has = await connection().getAccountInfo(pump.feeSharingConfigPda(m));
  const current = has ? pump.PUMP_SDK.decodeSharingConfig(has).shareholders.map((s) => s.address) : [user];
  const ixs = [await pump.PUMP_SDK.sweepCreatorFeeInstruction({ payer: user, mint: m, creator: curve.creator, quoteMint: quote, quoteTokenProgram: program })];
  if (hasPool) {
    const pool = await ammSweep(poolKey);
    ixs.push(await pump.PUMP_SDK.sweepPoolCreatorFeeInstruction({ payer: user, mint: m, coinCreator: pool, quoteMint: quote, quoteTokenProgram: program }));
  }
  if (!has) ixs.push(await pump.PUMP_SDK.createFeeSharingConfig({ creator: user, mint: m, pool: hasPool ? poolKey : null }));
  ixs.push(await pump.PUMP_SDK.updateFeeSharesV2({ authority: user, mint: m, currentShareholders: current, newShareholders: c.shares.map((s: Shareholder) => ({ address: pk(s.address), shareBps: s.bps })), quoteMint: quote, quoteTokenProgram: program }));
  const [{ blockhash, lastValidBlockHeight }, table] = await Promise.all([connection().getLatestBlockhash(), lookupTable()]);
  const t = pack(user, ixs, blockhash, table, 700_000);
  if (!t) throw new Problem("The lock does not fit in one transaction. Set LOOKUP_TABLE on the server.", 500);
  return { id: c.launch_id, mint, lastValidBlockHeight, steps: [{ label: "Lock its tax", tx: Buffer.from(t.serialize()).toString("base64") }] };
}
const ammSweep = async (poolKey: ReturnType<typeof pk>) => amm.PUMP_AMM_SDK.decodePool((await connection().getAccountInfo(poolKey))!).coinCreator;

/** Turns RPC noise into something a person can act on. */
export function explain(e: any): string {
  const text = [e?.message, ...(e?.logs ?? e?.transactionLogs ?? [])].join("\n");
  if (/insufficient lamports|insufficient funds|debit an account but found no record/i.test(text)) return "The wallet does not have enough SOL for this.";
  if (/slippage|TooMuchSolRequired|TooLittleSolReceived|0x1772|0x1773/i.test(text)) return "The price moved past your slippage limit. Try again, or allow more.";
  if (/blockhash not found/i.test(text)) return "The transaction took too long to sign. Try again.";
  const m = /Error Message: ([^\n]+)/.exec(text);
  return m ? `Pump.fun refused it: ${m[1]}` : `Solana refused it: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`;
}
export { keeper, big, TOKEN_2022_PROGRAM_ID };

/** Clears launches that were never signed, and puts their addresses back on the shelf. */
export async function clearDrafts() {
  for (const c of await q("select mint, launch_id from coins where status='draft' and not sample and created_at < now() - interval '1 hour'")) {
    if ((await settleLaunch(c.mint)) !== "draft") continue;
    await dbTx(async (d) => {
      await d("delete from coins where mint=$1 and status='draft'", [c.mint]);
      await d("delete from media where id=$1", [c.launch_id]);
      await d("delete from meta where id=$1", [c.launch_id]);
      await d("update mints set used_by=null, used_at=null where address=$1 and used_by=$2", [c.mint, c.launch_id]);
    });
  }
  await q("update mints set used_by=null, used_at=null where used_by is not null and used_at < now() - interval '1 hour' and not exists(select 1 from coins where coins.mint=mints.address)");
}
export { stock };
