/** Things the server sorts out for itself, and the checklist that shows what is left for a person to do. */
import { AddressLookupTableProgram, ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import { NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { chainReady, config, platformProblem } from "./config.js";
import { q } from "./db.js";
import { keeper } from "./keys.js";
import { build, cached, connection, forget, lookupTable, pump, push, sigOf } from "./chain.js";
import { ENDING, finderReady, stock } from "./vanity.js";
import { rehearse } from "./launch.js";

/** Accounts shared by every launch: whatever two unrelated launches have in common. */
export async function sharedAccounts(): Promise<PublicKey[]> {
  const accounts = async () => {
    const mint = Keypair.generate().publicKey, user = Keypair.generate().publicKey, other = Keypair.generate().publicKey;
    const ixs = [
      await pump.PUMP_SDK.createV2Instruction({ mint, name: "a", symbol: "a", uri: "a", creator: user, user, mayhemMode: false }),
      await pump.PUMP_SDK.createFeeSharingConfig({ creator: user, mint, pool: null }),
      await pump.PUMP_SDK.updateFeeSharesV2({ authority: user, mint, currentShareholders: [user], newShareholders: [{ address: other, shareBps: 10_000 }], quoteMint: NATIVE_MINT, quoteTokenProgram: TOKEN_PROGRAM_ID }),
    ];
    return new Set(ixs.flatMap((i) => [i.programId, ...i.keys.map((k) => k.pubkey)]).map((k) => k.toBase58()));
  };
  const [a, b] = [await accounts(), await accounts()];
  return [...a].filter((k) => b.has(k)).concat(ComputeBudgetProgram.programId.toBase58()).map((k) => new PublicKey(k));
}

const NEED = 0.02;
const balance = () => cached("keeper-balance", 20_000, async () => (await connection().getBalance(keeper().publicKey)) / 1e9);
/** Makes the lookup table once the keeper has SOL. It is what lets a launch and its lock share one transaction. */
export async function ensureTable() {
  if (config.lookupTable || (await q("select 1 from settings where k='lookup_table'")).length) return;
  if ((await balance()) < NEED) return;
  const me = keeper();
  const [create, table] = AddressLookupTableProgram.createLookupTable({ authority: me.publicKey, payer: me.publicKey, recentSlot: await connection().getSlot("finalized") });
  const extend = AddressLookupTableProgram.extendLookupTable({ payer: me.publicKey, authority: me.publicKey, lookupTable: table, addresses: await sharedAccounts() });
  const { tx, lastValidBlockHeight } = await build(me.publicKey, [create, extend], 100_000);
  tx.sign([me]);
  const r = await push(tx.serialize(), sigOf(tx), lastValidBlockHeight);
  if (r !== "confirmed") throw new Error(`${r} ${sigOf(tx)}`);
  await q("insert into settings values('lookup_table',$1) on conflict(k) do nothing", [table.toBase58()]);
  forget("lut");
}

export type Check = { name: string; ok: boolean; note: string };
/** Read by the /setup page. Shows only public facts: no keys, and no part of the RPC address. */
export const checklist = () =>
  cached("checklist", 15_000, async (): Promise<{ live: boolean; keeper?: string; checks: Check[] }> => {
    const checks: Check[] = [];
    const add = (name: string, ok: boolean, note: string) => (checks.push({ name, ok, note }), ok);
    add("Database", Boolean(config.databaseUrl), config.databaseUrl ? "Connected." : "Set DATABASE_URL.");
    add("Secret seed", config.masterSeed.length >= 32, config.masterSeed.length >= 32 ? "Set. Copy MASTER_SEED from Render and keep it somewhere safe and offline." : "Set MASTER_SEED to at least 32 random characters.");
    const seeded = config.masterSeed.length >= 32, me = seeded ? keeper().publicKey.toBase58() : undefined;
    if (seeded && config.databaseUrl) {
      const n = await stock();
      add("flappy addresses", n > 0, finderReady() ? `${n} ready, each ending in ${ENDING} in some mix of capitals. More are found in the background.` : `${n} ready. The finder didn't compile, so no more will be found.`);
    }
    const wrong = platformProblem();
    add("Flappy's fee", !wrong, wrong ?? (config.platformBps || config.platformSolBps ? `${config.platformBps / 100}% of every trade where creators set the tax. ${config.platformSolBps / 100}% of the tax on SOL and USDC pairs. Paid to ${config.platformWallet}.` : "Off. Set PLATFORM_BPS and PLATFORM_WALLET to charge one."));
    if (!config.rpcUrl) add("Solana RPC", false, "Add RPC_URL in Render. Use a paid plan from Helius, Triton or QuickNode.");
    if (!chainReady()) return { live: false, keeper: me, checks };
    let up = false;
    try { await connection().getSlot(); up = true; add("Solana RPC", true, "Answering."); } catch { add("Solana RPC", false, "RPC_URL is set but not answering. Check the address and key."); }
    if (!up) return { live: false, keeper: me, checks };
    // Holder payouts need an index that free endpoints switch off. An unused mint keeps the answer tiny.
    const index = await connection().getProgramAccounts(new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"), { dataSlice: { offset: 0, length: 0 }, filters: [{ memcmp: { offset: 0, bytes: Keypair.generate().publicKey.toBase58() } }] }).then(() => true, () => false);
    add("Holder lookups", index, index ? "This RPC can list a coin's holders." : "This RPC won't list holders, so holder payouts and draws can't run. Use a paid plan.");
    const sol = await balance().catch(() => 0), table = await lookupTable().catch(() => null);
    add("Keeper wallet", sol >= NEED, `${sol.toFixed(4)} SOL. ${sol >= 0.05 ? "It pays network fees." : "Send it about 0.1 SOL. It pays network fees."}`);
    add("Lookup table", Boolean(table), table ? "Made. A launch and its tax lock go in one transaction." : "Made automatically a minute after the keeper has SOL.");
    if (sol >= NEED && table) { const r = await cached("rehearsal", 600_000, rehearse).catch((e) => ({ ok: false, note: String(e.message).slice(0, 200) })); add("Launch rehearsal", r.ok, r.note); if (!r.ok) forget("rehearsal"); }
    else add("Launch rehearsal", false, "Runs once the keeper has SOL and the lookup table is made.");
    // Missing addresses only mean ordinary ones, so they don't hold launches back.
    return { live: checks.every((c) => c.ok || c.name === "flappy addresses"), keeper: me, checks };
  });
