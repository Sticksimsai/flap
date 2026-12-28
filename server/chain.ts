import {
  AddressLookupTableAccount, ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram,
  TransactionInstruction, TransactionMessage, VersionedTransaction,
} from "@solana/web3.js";
import {
  AccountLayout, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createTransferCheckedInstruction,
  createTransferCheckedWithTransferHookInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import * as pump from "@pump-fun/pump-sdk";
import * as amm from "@pump-fun/pump-swap-sdk";
import BN from "bn.js";
import bs58 from "bs58";
import { config } from "./config.js";
import { q } from "./db.js";

export const COIN_DECIMALS = 6;
/** Smallest balance a plain wallet can keep. Transfers that leave less are rejected by Solana. */
export const WALLET_RENT = 890_880n;
export const big = (x: { toString(): string }) => BigInt(x.toString());
export const bn = (x: bigint | number) => new BN(x.toString());
export const pk = (s: string) => new PublicKey(s);
export const isSol = (mint: string) => mint === NATIVE_MINT.toBase58();

let conn: Connection;
export const connection = () => (conn ??= new Connection(config.rpcUrl, "confirmed"));
let online: pump.OnlinePumpSdk, onlineAmm: amm.OnlinePumpAmmSdk;
export const sdk = () => (online ??= new pump.OnlinePumpSdk(connection()));
export const ammSdk = () => (onlineAmm ??= new amm.OnlinePumpAmmSdk(connection()));

export type Coin = {
  mint: string; quote_mint: string; quote_decimals: number; quote_program: string; quote_symbol: string;
  graduated: boolean; creator: string; shares: { address: string; bps: number; route: string }[]; alloc: any; [k: string]: any;
};

const memo = new Map<string, { at: number; v: Promise<any> }>();
export const forget = (key: string) => void memo.delete(key);
/** Shares one in-flight call between callers and keeps the answer for `ms`. */
export function cached<T>(key: string, ms: number, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.v;
  const v = fn();
  memo.set(key, { at: Date.now(), v });
  v.catch(() => memo.delete(key));
  if (memo.size > 5000) for (const [k, m] of memo) if (Date.now() - m.at > 600_000) memo.delete(k);
  return v;
}
export const global = () => cached("global", 60_000, () => sdk().fetchGlobal());
export const feeConfig = () => cached("feeConfig", 60_000, () => sdk().fetchFeeConfig());

export const lookupTable = () =>
  cached("lut", 600_000, async (): Promise<AddressLookupTableAccount | null> => {
    const at = config.lookupTable || (await q("select v from settings where k='lookup_table'"))[0]?.v;
    return at ? (await connection().getAddressLookupTable(pk(at))).value : null;
  });

export type Built = { tx: VersionedTransaction; lastValidBlockHeight: number };
/** Null when the instructions are too big for one Solana transaction (1,232 bytes). */
export function pack(
  payer: PublicKey, ixs: TransactionInstruction[], blockhash: string, table: AddressLookupTableAccount | null, units: number,
): VersionedTransaction | null {
  const all = [
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 200_000 }),
    ...ixs,
  ];
  try {
    const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: all }).compileToV0Message(table ? [table] : []);
    const tx = new VersionedTransaction(msg);
    return tx.serialize().length <= 1232 ? tx : null;
  } catch (e) {
    if (e instanceof RangeError || /overrun/i.test(String(e))) return null;
    throw e;
  }
}
export async function build(payer: PublicKey, ixs: TransactionInstruction[], units = 400_000): Promise<Built> {
  const [{ blockhash, lastValidBlockHeight }, table] = await Promise.all([connection().getLatestBlockhash(), lookupTable()]);
  const tx = pack(payer, ixs, blockhash, table, units);
  if (!tx) throw new Error("Transaction is too large");
  return { tx, lastValidBlockHeight };
}
export const sigOf = (tx: VersionedTransaction) => bs58.encode(tx.signatures[0]);

export type Outcome = "confirmed" | "failed" | "expired" | "waiting";
export async function outcome(sig: string, lastHeight: number): Promise<Outcome> {
  // Height is read first: a transaction that is missing after its height has passed can never land.
  const height = await connection().getBlockHeight("confirmed");
  const st = (await connection().getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
  if (st?.err) return "failed";
  if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return "confirmed";
  return !st && height > lastHeight + 20 ? "expired" : "waiting";
}
/** Sends and resends until the network answers or the transaction expires. */
export async function push(raw: Uint8Array, sig: string, lastHeight: number, forMs = 75_000): Promise<Outcome> {
  const until = Date.now() + forMs;
  for (let i = 0; ; i++) {
    try {
      await connection().sendRawTransaction(raw, { skipPreflight: i > 0, maxRetries: 0 });
    } catch (e) {
      // A failed simulation means it never reached the network. Anything else, such as a
      // dropped connection, may still have gone out, so keep watching for it.
      if (i === 0 && /simulation failed|failed to deserialize|signature verification/i.test(String((e as Error)?.message))) throw e;
      if (i === 0) console.warn("send", sig, (e as Error)?.message);
    }
    await new Promise((r) => setTimeout(r, 2500));
    const o = await outcome(sig, lastHeight).catch(() => "waiting" as const);
    if (o !== "waiting") return o;
    if (Date.now() > until) return "waiting";
  }
}

export const quoteAta = (owner: string, c: Pick<Coin, "quote_mint" | "quote_program">) =>
  getAssociatedTokenAddressSync(pk(c.quote_mint), pk(owner), true, pk(c.quote_program));
export const coinAta = (owner: string, mint: string) =>
  getAssociatedTokenAddressSync(pk(mint), pk(owner), true, TOKEN_2022_PROGRAM_ID);

/** Raw token balance; 0 when the account does not exist. */
export async function tokenBalance(ata: PublicKey): Promise<bigint> {
  const info = await connection().getAccountInfo(ata);
  if (!info || info.data.length < AccountLayout.span) return 0n;
  return AccountLayout.decode(info.data.subarray(0, AccountLayout.span)).amount;
}

/** Moves the coin's pair token. SOL goes as SOL. */
export async function payIx(c: Coin, from: PublicKey, to: string, amount: bigint): Promise<TransactionInstruction> {
  if (isSol(c.quote_mint)) return SystemProgram.transfer({ fromPubkey: from, toPubkey: pk(to), lamports: amount });
  const src = quoteAta(from.toBase58(), c), dst = quoteAta(to, c), program = pk(c.quote_program);
  if (program.equals(TOKEN_2022_PROGRAM_ID))
    return createTransferCheckedWithTransferHookInstruction(
      connection(), src, pk(c.quote_mint), dst, from, amount, c.quote_decimals, [], "confirmed", program);
  return createTransferCheckedInstruction(src, pk(c.quote_mint), dst, from, amount, c.quote_decimals, [], TOKEN_PROGRAM_ID);
}

/** Tax that Pump.fun has collected for this coin and not yet paid to its routes. */
export async function pendingTax(c: Coin): Promise<bigint> {
  const cfg = pump.feeSharingConfigPda(pk(c.mint));
  const vault = pump.creatorVaultPda(cfg), ammVault = pump.ammCreatorVaultPda(cfg);
  const program = pk(c.quote_program), quote = pk(c.quote_mint);
  const pool = pump.canonicalPumpPoolPdaWithQuote(pk(c.mint), quote);
  const [curve, vaultInfo, vaultAta, ammAta, poolInfo] = await connection().getMultipleAccountsInfo([
    pump.bondingCurvePda(pk(c.mint)), vault, getAssociatedTokenAddressSync(quote, vault, true, program),
    getAssociatedTokenAddressSync(quote, ammVault, true, program), pool,
  ]);
  const tok = (i: typeof curve) => (i && i.data.length >= AccountLayout.span ? AccountLayout.decode(i.data.subarray(0, AccountLayout.span)).amount : 0n);
  let sum = tok(ammAta);
  if (curve) sum += big(pump.PUMP_SDK.decodeBondingCurve(curve).creatorFee);
  if (isSol(c.quote_mint)) sum += vaultInfo && BigInt(vaultInfo.lamports) > WALLET_RENT ? BigInt(vaultInfo.lamports) - WALLET_RENT : 0n;
  else sum += tok(vaultAta);
  if (poolInfo) sum += big(amm.PUMP_AMM_SDK.decodePool(poolInfo).creatorFees);
  return sum;
}

export type Market = { price: number; mcap: number; progress: number; graduated: boolean; quoteReserve: bigint };
/** Price in the pair token, read straight from the curve or the pool. */
export async function market(c: Coin): Promise<Market | null> {
  const info = await connection().getAccountInfo(pump.bondingCurvePda(pk(c.mint)));
  if (!info) return null;
  const curve = pump.PUMP_SDK.decodeBondingCurve(info);
  const unit = 10 ** (COIN_DECIMALS - c.quote_decimals);
  const supply = 1e9;
  if (!curve.complete) {
    const g = await global();
    const price = (Number(curve.virtualQuoteReserves.toString()) / Number(curve.virtualTokenReserves.toString())) * unit;
    const progress = 1 - Number(curve.realTokenReserves.toString()) / Number(g.initialRealTokenReserves.toString());
    return { price, mcap: price * supply, progress: Math.max(0, Math.min(1, progress)), graduated: false, quoteReserve: big(curve.virtualQuoteReserves) };
  }
  const poolKey = pump.canonicalPumpPoolPdaWithQuote(pk(c.mint), pk(c.quote_mint));
  const poolInfo = await connection().getAccountInfo(poolKey);
  if (!poolInfo) return { price: c.price ?? 0, mcap: c.mcap ?? 0, progress: 1, graduated: false, quoteReserve: 0n };
  const pool = amm.PUMP_AMM_SDK.decodePool(poolInfo);
  const [base, quote] = await Promise.all([tokenBalance(pool.poolBaseTokenAccount), tokenBalance(pool.poolQuoteTokenAccount)]);
  const q = quote + big(pool.virtualQuoteReserves);
  const price = base > 0n ? (Number(q) / Number(base)) * unit : 0;
  return { price, mcap: price * supply, progress: 1, graduated: true, quoteReserve: quote };
}

export type Trade = { ixs: TransactionInstruction[]; out: bigint };
/** Spends exactly `amount` of the pair token (or sells `amount` coins). Works before and after graduation. */
export async function trade(c: Coin, user: PublicKey, side: "buy" | "sell", amount: bigint, slippage: number): Promise<Trade> {
  const mint = pk(c.mint), quote = pk(c.quote_mint);
  const st = await sdk().fetchBuyState(mint, user, TOKEN_2022_PROGRAM_ID, quote);
  if (!st.bondingCurve.complete) {
    const [g, f] = await Promise.all([global(), feeConfig()]);
    const mintSupply = st.bondingCurve.tokenTotalSupply;
    const common = { bondingCurve: st.bondingCurve, mint, user, slippage, quoteTokenProgram: st.quoteTokenProgram, buybackFeeRecipient: g.buybackFeeRecipients[0] };
    if (side === "buy") {
      const out = pump.getBuyV3TokenAmountFromQuoteAmount({
        global: g, feeConfig: f, mintSupply, bondingCurve: st.bondingCurve, amount: bn(amount),
        curveBaseTokenBalance: st.curveBaseTokenBalance, quoteTransferFee: st.quoteTransferFee,
      });
      const ixs = await pump.PUMP_SDK.buyExactQuoteInV3Instructions({
        ...common, associatedUserAccountInfo: st.associatedUserAccountInfo, amount: out, quoteAmount: bn(amount),
      });
      return { ixs, out: big(out) };
    }
    const out = pump.getSellSolAmountFromTokenAmount({
      global: g, feeConfig: f, mintSupply, bondingCurve: st.bondingCurve, amount: bn(amount), quoteTransferFee: st.quoteTransferFee,
    });
    return { ixs: await pump.PUMP_SDK.sellV3Instructions({ ...common, amount: bn(amount), quoteAmount: out }), out: big(out) };
  }
  const poolKey = pump.canonicalPumpPoolPdaWithQuote(mint, quote);
  if (!(await connection().getAccountInfo(poolKey))) throw new Error("This coin is moving to PumpSwap. Try again in a minute.");
  const s = await ammSdk().swapSolanaState(poolKey, user);
  const args = {
    slippage, baseReserve: s.poolBaseAmount, quoteReserve: s.poolQuoteAmount, virtualQuoteReserves: s.pool.virtualQuoteReserves,
    feeBucketsTotal: s.pool.protocolFees.add(s.pool.creatorFees), globalConfig: s.globalConfig, baseMintAccount: s.baseMintAccount,
    baseMint: s.baseMint, coinCreator: s.pool.coinCreator, creator: s.pool.creator, feeConfig: s.feeConfig, quoteMint: s.pool.quoteMint,
    isMayhemMode: s.pool.isMayhemMode, creatorFeeBps: s.pool.creatorFeeBps, quoteTransferFee: s.quoteTransferFee,
  };
  if (side === "buy") {
    const out = amm.buyQuoteInput({ ...args, quote: bn(amount) });
    return { ixs: await amm.PUMP_AMM_SDK.buyQuoteInput(s, bn(amount), slippage), out: big(out.base) };
  }
  const out = amm.sellBaseInput({ ...args, base: bn(amount) });
  return { ixs: await amm.PUMP_AMM_SDK.sellBaseInput(s, bn(amount), slippage), out: big(out.uiQuote) };
}

/** Everyone holding at least `min` raw units, leaving out pools, curves and other program accounts. */
export async function holders(mint: string, min: bigint, skip: Set<string>): Promise<Map<string, bigint>> {
  const rows = await connection().getProgramAccounts(TOKEN_2022_PROGRAM_ID, {
    commitment: "confirmed", dataSlice: { offset: 32, length: 40 }, filters: [{ memcmp: { offset: 0, bytes: mint } }],
  });
  const sum = new Map<string, bigint>();
  for (const { account } of rows) {
    if (account.data.length < 40) continue;
    const owner = new PublicKey(account.data.subarray(0, 32));
    const amount = account.data.readBigUInt64LE(32);
    if (amount === 0n || !PublicKey.isOnCurve(owner.toBytes())) continue;
    const k = owner.toBase58();
    if (!skip.has(k)) sum.set(k, (sum.get(k) ?? 0n) + amount);
  }
  for (const [k, v] of sum) if (v < min) sum.delete(k);
  return sum;
}

export type Pair = { mint: string; symbol: string; name: string; image: string; decimals: number; program: string; kind: "sol" | "stable" | "custom" };
const KNOWN: Record<string, [string, string]> = {
  So11111111111111111111111111111111111111112: ["SOL", "Solana"],
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: ["USDC", "USD Coin"],
};
export type Dex = { symbol: string; name: string; image: string; priceUsd: number; volume: number; change: number };
/** Names, pictures and 24h figures from DexScreener. Missing data is fine; nothing on chain depends on it. */
export async function dex(mints: string[]): Promise<Map<string, Dex>> {
  const out = new Map<string, Dex & { liq: number }>();
  for (let i = 0; i < mints.length; i += 30) {
    try {
      const r = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${mints.slice(i, i + 30).join(",")}`, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      for (const p of (await r.json()) as any[]) {
        const m = p.baseToken?.address, liq = Number(p.liquidity?.usd ?? 0), old = out.get(m);
        const volume = Number(p.volume?.h24 ?? 0) + (old?.volume ?? 0);
        const best = old && old.liq >= liq ? old : { symbol: p.baseToken?.symbol ?? "", name: p.baseToken?.name ?? "", image: p.info?.imageUrl ?? "", priceUsd: Number(p.priceUsd ?? 0), change: Number(p.priceChange?.h24 ?? 0), liq, volume };
        out.set(m, { ...best, volume });
      }
    } catch { /* carry on without it */ }
  }
  return out;
}
/** Pump.fun's own fee schedule covers SOL and USDC. Everything else can carry its own rate. */
const kindOf = (mint: string): Pair["kind"] => (isSol(mint) ? "sol" : pump.isExoticQuoteMint(pk(mint)) ? "custom" : "stable");
export const pairs = () =>
  cached("pairs", 600_000, async (): Promise<Pair[]> => {
    const list = await sdk().fetchSupportedQuoteMints();
    const mints = list.map((l) => l.mint.toBase58());
    const [infos, info] = await Promise.all([connection().getMultipleAccountsInfo(list.slice(0, 100).map((l) => l.mint)), dex(mints)]);
    return mints.slice(0, 100).flatMap((mint, i): Pair[] => {
      const acc = infos[i];
      if (!acc) return [];
      const d = info.get(mint), k = KNOWN[mint];
      return [{
        mint, symbol: k?.[0] ?? d?.symbol ?? mint.slice(0, 4), name: k?.[1] ?? d?.name ?? mint, image: d?.image ?? "",
        decimals: acc.data[44], program: acc.owner.toBase58(),
        kind: kindOf(mint),
      }];
    });
  });
/** Any pair Pump.fun accepts, including another Pump.fun coin. */
export async function resolvePair(mint: string): Promise<{ pair: Pair; resolved: pump.ResolvedQuoteMint }> {
  const resolved = await sdk().resolveQuoteMint(pk(mint));
  const listed = (await pairs()).find((p) => p.mint === mint);
  if (listed) return { pair: listed, resolved };
  const d = (await dex([mint])).get(mint);
  return {
    resolved,
    pair: { mint, symbol: d?.symbol || mint.slice(0, 4), name: d?.name || mint, image: d?.image || "", decimals: resolved.decimals, program: resolved.quoteTokenProgram.toBase58(), kind: kindOf(mint) },
  };
}
export { pump, amm, Keypair, TOKEN_2022_PROGRAM_ID, NATIVE_MINT };
