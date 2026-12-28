/**
 * One-off: makes the lookup table that lets a launch fit in a single transaction.
 * Run it once with RPC_URL and MASTER_SEED set and about 0.02 SOL in the keeper wallet.
 */
import { AddressLookupTableProgram, ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import { NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { chainReady } from "../server/config.js";
import { keeper } from "../server/keys.js";
import { build, connection, pump, push, sigOf } from "../server/chain.js";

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

async function main() {
  if (!chainReady()) throw new Error("Set RPC_URL and MASTER_SEED first (openssl rand -hex 32 makes a seed).");
  const me = keeper();
  const sol = (await connection().getBalance(me.publicKey)) / 1e9;
  console.log(`Keeper wallet: ${me.publicKey.toBase58()} (${sol} SOL)`);
  if (sol < 0.02) { console.log("Send it at least 0.02 SOL, then run this again."); process.exit(1); }
  const [create, table] = AddressLookupTableProgram.createLookupTable({ authority: me.publicKey, payer: me.publicKey, recentSlot: (await connection().getSlot("finalized")) });
  const extend = AddressLookupTableProgram.extendLookupTable({ payer: me.publicKey, authority: me.publicKey, lookupTable: table, addresses: await sharedAccounts() });
  const { tx, lastValidBlockHeight } = await build(me.publicKey, [create, extend], 100_000);
  tx.sign([me]);
  const r = await push(tx.serialize(), sigOf(tx), lastValidBlockHeight);
  if (r !== "confirmed") throw new Error(`Lookup table ${r}: ${sigOf(tx)}`);
  console.log(`\nDone. Set this on the server:\n\nLOOKUP_TABLE=${table.toBase58()}\n`);
}
if (process.argv[1]?.includes("setup")) main().catch((e) => { console.error(e.message); process.exit(1); });
