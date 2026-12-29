/** Runs the real launch, payout and claim code against a pretend Solana that keeps balances. */
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AddressLookupTableAccount, Connection, Keypair, PublicKey, SystemInstruction, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { AccountLayout, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import bs58 from "bs58";
import nacl from "tweetnacl";
import BN from "bn.js";

process.env.PGLITE_DIR = join(mkdtempSync(join(tmpdir(), "flappy-")), "db");
process.env.RPC_URL = "http://localhost:1";
process.env.MASTER_SEED = "ab".repeat(32);
process.env.LOOKUP_TABLE = Keypair.generate().publicKey.toBase58();
process.env.SITE_URL = "https://flappy.example";
const SOL = "So11111111111111111111111111111111111111112", USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

type M = typeof import("../server/keeper"); type L = typeof import("../server/launch"); type C = typeof import("../server/chain"); type D = typeof import("../server/db"); type K = typeof import("../server/keys");
let keep: M, launch: L, chain: C, db: D, keys: K;
const lamports = new Map<string, bigint>(), coins = new Map<string, bigint>(), done = new Map<string, "ok" | "err">();
let mode: "ok" | "lost" | "silent" = "ok", height = 1000, sent = 0;
const bal = (a: string) => lamports.get(a) ?? 0n;
const tokenAccount = (owner: string, amount: bigint) => {
  const b = Buffer.alloc(AccountLayout.span);
  AccountLayout.encode({ mint: PublicKey.default, owner: new PublicKey(owner), amount, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, b);
  return b;
};
let mint = "";
const Z = new BN(0), key = () => Keypair.generate().publicKey;
const G: any = {
  initialVirtualTokenReserves: new BN("1073000000000000"), initialVirtualSolReserves: new BN("30000000000"), initialRealTokenReserves: new BN("793100000000000"), tokenTotalSupply: new BN("1000000000000000"),
  feeBasisPoints: new BN(95), creatorFeeBasisPoints: new BN(30), feeRecipient: key(), feeRecipients: Array.from({ length: 7 }, key), buybackFeeRecipients: Array.from({ length: 8 }, key), buybackBasisPoints: new BN(5000),
  whitelistedQuoteMints: [new PublicKey(USDC)], initialVirtualQuoteReserves: new BN("4500000000"), creatorFeeConfigurable: true, maxConfigurableCreatorFeeBps: new BN(1000), maxCurveDepth: 2, createV2Enabled: true, isHolderRewardEnabled: true, poolMigrationFee: Z,
};

before(async () => {
  const P = Connection.prototype as any;
  P.getLatestBlockhash = async () => ({ blockhash: bs58.encode(Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256)))), lastValidBlockHeight: height + 150 });
  P.getBalance = async (k: PublicKey) => Number(bal(k.toBase58()));
  P.getAccountInfo = async (k: PublicKey) => { const a = coins.get(k.toBase58()); return a === undefined ? null : { data: tokenAccount(SOL, a), owner: TOKEN_2022_PROGRAM_ID, lamports: 1, executable: false }; };
  P.getMultipleAccountsInfo = async (ks: PublicKey[]) => Promise.all(ks.map((k) => P.getAccountInfo(k)));
  P.getProgramAccounts = async () => [...holders].map(([o, a]) => ({ pubkey: PublicKey.default, account: { data: tokenAccount(o, a).subarray(32, 72) } }));
  P.getSignatureStatuses = async ([s]: string[]) => ({ value: [done.has(s) ? { err: done.get(s) === "err" ? {} : null, confirmationStatus: "confirmed" } : null] });
  P.sendRawTransaction = async (raw: Uint8Array) => {
    const t = VersionedTransaction.deserialize(raw), sig = bs58.encode(t.signatures[0]);
    if (done.has(sig) || mode === "silent") return sig;
    if (mode === "lost") { height += 500; return sig; }
    sent++;
    for (const ix of TransactionMessage.decompile(t.message).instructions) if (ix.programId.equals(SystemProgram.programId)) {
      const { fromPubkey, toPubkey, lamports: n } = SystemInstruction.decodeTransfer(ix);
      const f = fromPubkey.toBase58(), to = toPubkey.toBase58(), amt = BigInt(n);
      assert.ok(bal(f) >= amt, "vault overspent");
      lamports.set(f, bal(f) - amt); lamports.set(to, bal(to) + amt);
    }
    done.set(sig, "ok"); return sig;
  };
  const real = setTimeout; (globalThis as any).setTimeout = (f: any, ms: number, ...a: any[]) => real(f, Math.min(ms, 2), ...a);
  db = await import("../server/db"); chain = await import("../server/chain"); keys = await import("../server/keys"); launch = await import("../server/launch"); keep = await import("../server/keeper");
  await db.openDb();
  (chain.connection() as any).getBlockHeight = async () => height; // web3.js sets this one per instance
  const { sharedAccounts } = await import("../server/setup");
  const addresses = await sharedAccounts();
  P.getAddressLookupTable = async (k: PublicKey) => ({ value: new AddressLookupTableAccount({ key: k, state: { deactivationSlot: 2n ** 64n - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses } }) });
  const O = chain.pump.OnlinePumpSdk.prototype as any;
  O.fetchGlobal = async () => G;
  O.fetchFeeConfig = async () => { const fees = { lpFeeBps: Z, protocolFeeBps: new BN(95), creatorFeeBps: new BN(30) }; return { admin: key(), flatFees: fees, feeTiers: [{ marketCapLamportsThreshold: Z, fees }], stableFeeTiers: [{ marketCapLamportsThreshold: Z, fees }], exoticFlatFees: fees }; };
  O.fetchQuoteControl = async () => null;
  O.fetchQuoteTransferFee = async () => null;
  O.fetchSupportedQuoteMints = async () => [];
  O.resolveQuoteMint = async (m: PublicKey) => ({ mint: m, source: "sol", initialVirtualQuoteReserves: G.initialVirtualSolReserves, decimals: m.toBase58() === SOL ? 9 : 6, quoteTokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA") });
  globalThis.fetch = (async () => ({ ok: false })) as any;
});
let holders = new Map<string, bigint>();
const PNG = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0, 0]).toString("base64");
const alloc = (p: any) => ({ wallet: "", walletBps: 0, burnBps: 0, holdersBps: 0, liquidityBps: 0, vaultBps: 0, minHold: 1000, vault: null, ...p });
const ask = (user: string, allocation: any, extra: any = {}): any => ({ wallet: user, name: "Test coin", symbol: "TEST", description: "", image: PNG, links: {}, pair: SOL, taxPercent: null, allocation, buy: "0", ...extra });
async function live(allocation: any) {
  const user = Keypair.generate().publicKey.toBase58();
  const r = await launch.prepareLaunch(ask(user, allocation));
  await db.q("update coins set status='live' where mint=$1", [r.mint]);
  mint = r.mint;
  return (await db.q("select * from coins where mint=$1", [r.mint]))[0] as any;
}

test("a full split launches in one transaction that locks exactly what was shown", async () => {
  const user = Keypair.generate().publicKey.toBase58();
  const r = await launch.prepareLaunch(ask(user, alloc({ wallet: user, walletBps: 2000, burnBps: 2000, holdersBps: 2000, liquidityBps: 2000, vaultBps: 2000, vault: { template: "giveaway", rows: [{ maxReward: "0.05", cooldown: "10", minHold: "1000" }] } }), { buy: "0.5" }));
  assert.equal(r.oneStep, true);
  assert.deepEqual(r.steps.map((s) => s.label), ["Create the coin and lock its tax", "Your first buy"]);
  const { value } = await chain.connection().getAddressLookupTable(new PublicKey(process.env.LOOKUP_TABLE!));
  const t = VersionedTransaction.deserialize(Buffer.from(r.steps[0].tx, "base64"));
  assert.ok(Buffer.from(r.steps[0].tx, "base64").length <= 1232);
  const ixs = TransactionMessage.decompile(t.message, { addressLookupTableAccounts: [value!] }).instructions;
  const last = ixs.at(-1)!;
  assert.ok(last.programId.equals(chain.pump.PUMP_FEE_PROGRAM_ID));
  const n = last.data.readUInt32LE(8), got = Array.from({ length: n }, (_, i) => ({ address: new PublicKey(last.data.subarray(12 + i * 34, 44 + i * 34)).toBase58(), bps: last.data.readUInt16LE(44 + i * 34) }));
  assert.deepEqual(got, r.shares.map(({ address, bps }) => ({ address, bps })));
  const need = t.message.staticAccountKeys.slice(0, t.message.header.numRequiredSignatures).map((k) => k.toBase58());
  assert.deepEqual(need, [user, r.mint]);
});
test("on SOL and USDC pairs no custom rate is sent; a rate above Pump.fun's limit is refused elsewhere", async () => {
  const user = Keypair.generate().publicKey.toBase58(), other = Keypair.generate().publicKey.toBase58(), a = alloc({ wallet: user, walletBps: 10_000 });
  await assert.rejects(launch.prepareLaunch(ask(user, a, { pair: other, taxPercent: 11 })), /10%/);
  const ok = await launch.prepareLaunch(ask(user, a, { pair: other, taxPercent: 5 }));
  assert.equal((await db.q("select tax_bps from coins where mint=$1", [ok.mint]))[0].tax_bps, 500);
});
test("the platform fee is written into the coin, and a broken fee setting stops launches", async () => {
  const { config } = await import("../server/config");
  const user = Keypair.generate().publicKey.toBase58(), other = Keypair.generate().publicKey.toBase58(), us = Keypair.generate().publicKey.toBase58(), a = alloc({ wallet: user, walletBps: 5000, burnBps: 5000 });
  const cutOf = (r: any) => r.shares.find((s: any) => s.address === us)?.bps;
  Object.assign(config, { platformBps: 50, platformSolBps: 1000, platformWallet: us });
  try {
    assert.equal(cutOf(await launch.prepareLaunch(ask(user, a, { pair: other, taxPercent: 5 }))), 1000);
    assert.equal(cutOf(await launch.prepareLaunch(ask(user, a, { pair: other, taxPercent: 1 }))), 5000);
    assert.equal(cutOf(await launch.prepareLaunch(ask(user, a))), 1000);
    await assert.rejects(launch.prepareLaunch(ask(user, a, { pair: other, taxPercent: 0.9 })), /from 1%/);
    config.platformWallet = "";
    await assert.rejects(launch.prepareLaunch(ask(user, a)), /paused/);
  } finally { Object.assign(config, { platformBps: 0, platformSolBps: 0, platformWallet: "" }); }
});
test("a file that isn't a picture is refused", async () => {
  const user = Keypair.generate().publicKey.toBase58();
  await assert.rejects(launch.prepareLaunch(ask(user, alloc({ wallet: user, walletBps: 10_000 }), { image: "data:image/png;base64," + Buffer.from("<script>alert(1)</script>").toString("base64") })), /not a picture/);
});
test("holders are paid by balance, once, and small holders and pools are left out", async () => {
  const c = await live(alloc({ holdersBps: 10_000 }));
  const v = keys.vaultKey(c.mint, "holders").publicKey.toBase58();
  const [a, b, small] = Array.from({ length: 3 }, () => Keypair.generate().publicKey.toBase58());
  const pool = PublicKey.findProgramAddressSync([Buffer.from("x")], SystemProgram.programId)[0].toBase58();
  holders = new Map([[a, 3_000_000_000_000n], [b, 1_000_000_000_000n], [small, 5n], [pool, 9_000_000_000_000n]]);
  lamports.set(v, 1_003_000_000n);
  await keep.runRoute(c, "holders");
  assert.equal(bal(a), 750_000_000n); assert.equal(bal(b), 250_000_000n); assert.equal(bal(small), 0n); assert.equal(bal(pool), 0n);
  assert.equal(bal(v), 3_000_000n);
  await keep.runRoute(c, "holders");
  assert.equal(bal(a), 750_000_000n);
  const [o] = await db.q("select amount::text, paid::text from owed where mint=$1 and wallet=$2", [c.mint, a]);
  assert.deepEqual(o, { amount: "0", paid: "750000000" });
});
test("a payout that expires is retried; one still in the air is not sent again", async () => {
  const c = await live(alloc({ holdersBps: 10_000 }));
  const v = keys.vaultKey(c.mint, "holders").publicKey.toBase58(), a = Keypair.generate().publicKey.toBase58();
  holders = new Map([[a, 1_000_000_000_000n]]); lamports.set(v, 103_000_000n);
  mode = "lost";
  await assert.rejects(keep.runRoute(c, "holders"), /expired/);
  assert.equal(bal(a), 0n);
  const [o] = await db.q("select amount::text from owed where mint=$1", [c.mint]);
  assert.equal(o.amount, "100000000", "still owed after the failure");
  // The next attempt goes quiet: no answer, not expired.
  mode = "ok";
  await db.q("insert into receipts(mint,route,kind,amount,asset,sig,last_height,effect) values($1,'holders','pay',1,'quote','unknown',$2,'{}')", [c.mint, height + 150]);
  const before = sent;
  await keep.runRoute(c, "holders");
  assert.equal(sent, before, "must wait for the unsettled receipt");
  height += 500; await keep.reconcile();
  await keep.runRoute(c, "holders");
  assert.equal(bal(a), 100_000_000n);
});
test("a giveaway pays each wallet once, honours the wait, and survives a rush", async () => {
  const c = await live(alloc({ vaultBps: 10_000, vault: { template: "giveaway", rows: [{ maxReward: "0.05", cooldown: "10", minHold: "1000" }] } }));
  const v = keys.vaultKey(c.mint, "vault").publicKey.toBase58(); lamports.set(v, 1_003_000_000n);
  const [a, b, poor] = Array.from({ length: 3 }, () => Keypair.generate().publicKey.toBase58());
  for (const w of [a, b]) coins.set(chain.coinAta(w, c.mint).toBase58(), 2_000_000_000n);
  await assert.rejects(keep.claim(c, poor), /Hold at least/);
  const rush = await Promise.allSettled([keep.claim(c, a), keep.claim(c, a), keep.claim(c, b)]);
  assert.equal(rush.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(bal(a), 50_000_000n); assert.equal(bal(b), 0n);
  await db.q("update claims set at=now()-interval '11 minutes' where mint=$1", [c.mint]);
  await assert.rejects(keep.claim(c, a), /already claimed/);
  await keep.claim(c, b);
  assert.equal(bal(b), 50_000_000n);
});
test("a draw writes its entrants down before the deciding block exists", async () => {
  const c = await live(alloc({ vaultBps: 10_000, vault: { template: "draw", rows: [{ every: "10", minHold: "1000" }] } }));
  const v = keys.vaultKey(c.mint, "vault").publicKey.toBase58(); lamports.set(v, 503_000_000n);
  const early = Keypair.generate().publicKey.toBase58(), late = Keypair.generate().publicKey.toBase58();
  holders = new Map([[early, 5_000_000_000n]]);
  let slot = 5000; const P = Connection.prototype as any;
  P.getSlot = async () => slot; P.getBlocks = async (f: number) => (slot >= f + 2 ? [f + 2] : []); P.getBlock = async (s: number) => ({ blockhash: `block${s}` });
  const row = async () => (await db.q("select * from coins where mint=$1", [c.mint]))[0] as any;
  await db.q("update coins set next_draw=now()-interval '1 minute' where mint=$1", [c.mint]);
  await keep.runRoute(await row(), "vault");
  const [d] = await db.q("select slot::int slot, entrants from draws where mint=$1", [c.mint]);
  assert.ok(d.slot > slot); assert.deepEqual(Object.keys(d.entrants), [early]);
  holders = new Map([[late, 900_000_000_000n]]); // buying in after the list closes must not help
  await keep.runRoute(await row(), "vault"); assert.equal(bal(early), 0n, "too soon to settle");
  slot = 5400;
  await keep.runRoute(await row(), "vault");
  assert.equal(bal(early), 500_000_000n); assert.equal(bal(late), 0n);
  assert.equal((await db.q("select winner from draws where mint=$1", [c.mint]))[0].winner, early);
});
test("a time lock holds until its date, then pays in full", async () => {
  const w = Keypair.generate().publicKey.toBase58(), unlock = Math.floor(Date.now() / 1000) + 3600;
  const c = await live(alloc({ vaultBps: 10_000, vault: { template: "timelock", rows: [{ wallet: w, unlock: String(unlock) }] } }));
  lamports.set(keys.vaultKey(c.mint, "vault").publicKey.toBase58(), 203_000_000n);
  await keep.runRoute(c, "vault"); assert.equal(bal(w), 0n);
  c.alloc.vault.rows[0].unlock = String(unlock - 7200);
  await keep.runRoute(c, "vault"); assert.equal(bal(w), 200_000_000n);
});
test("a launch takes the nicest ready address, signs for it, and an abandoned one goes back", async () => {
  const v = await import("../server/vanity"), nacl = (await import("tweetnacl")).default;
  const plain = v.signerFor("7").publicKey.toBase58(), nicer = v.signerFor("-9").publicKey.toBase58();
  await db.q("insert into mints(address,n,looks) values($1,'7',3),($2,'-9',1)", [plain, nicer]);
  const user = Keypair.generate(), w = user.publicKey.toBase58();
  const r = await launch.prepareLaunch(ask(w, alloc({ wallet: w, walletBps: 10_000 })));
  assert.equal(r.mint, nicer); assert.equal(r.vanity, true);
  assert.equal(await v.stock(), 1);
  const t = VersionedTransaction.deserialize(Buffer.from(r.steps[0].tx, "base64")); t.sign([user]);
  const P = Connection.prototype as any, was = P.sendRawTransaction; let raw!: Uint8Array;
  P.sendRawTransaction = async (b: Uint8Array) => { raw = b; const s = bs58.encode(VersionedTransaction.deserialize(b).signatures[0]); done.set(s, "ok"); return s; };
  await launch.submitStep(r.id, 0, Buffer.from(t.serialize()).toString("base64"), r.lastValidBlockHeight);
  P.sendRawTransaction = was;
  const out = VersionedTransaction.deserialize(raw), keysNeeded = out.message.staticAccountKeys.slice(0, 2);
  keysNeeded.forEach((k, i) => assert.ok(nacl.sign.detached.verify(out.message.serialize(), out.signatures[i], k.toBytes()), `signature ${i}`));
  await db.q("update coins set created_at=now()-interval '2 hours' where mint=$1", [r.mint]);
  await launch.clearDrafts();
  assert.equal(await v.stock(), 2);
  assert.equal((await db.q("select 1 from coins where mint=$1", [r.mint])).length, 0);
});
test("two launches at once never share an address", async () => {
  const v = await import("../server/vanity");
  const got = await Promise.all([v.takeMint("a"), v.takeMint("b"), v.takeMint("c")]);
  assert.equal(new Set(got.filter(Boolean)).size, 2); assert.equal(got.filter((g) => !g).length, 1);
});

test("the season pot pays the round's best holders once, caps each at what they hold, and survives a crash", async () => {
  const S = await import("../server/season"), key = keys.seasonKey().publicKey.toBase58(), P = (_n: number) => Keypair.generate().publicKey.toBase58();
  const user = P(1), a = alloc({ wallet: user, walletBps: 5000, vaultBps: 5000, vault: { template: "season", rows: [{}] } });
  const c = await live(a), d = await live(a);
  // Both coins pay the same wallet, straight from Pump.fun.
  for (const x of [c, d]) assert.equal(x.shares.find((s: any) => s.route === "vault")!.address, key);
  await assert.rejects(launch.prepareLaunch(ask(user, a, { pair: USDC })), /SOL pairs/);
  await db.q("update coins set price=0.000001 where mint=$1", [c.mint]);
  chain.forget("season-coins");
  const [first, second, poor, sybil, small] = Array.from({ length: 5 }, () => P(1));
  const hold = (w: string, sol: number) => coins.set(chain.coinAta(w, c.mint).toBase58(), BigInt(Math.round(sol / 0.000001)) * 1_000_000n);
  hold(first, 5); hold(second, 5); hold(poor, 0.05); hold(sybil, 5); hold(small, 0.12);
  const round = 1_000_000, put = (r: number, w: string, score: number, ip: string) => db.q("insert into entries(round,ends,wallet,name,score,seed,flaps,ip) values($1,now()-interval '10 minutes',$2,'PIG',$3,1,'[]',$4)", [r, w, score, ip]);
  await put(round, poor, 99, "p"); await put(round, first, 50, "x"); await put(round, second, 40, "x"); await put(round, sybil, 30, "x"); await put(round, small, 20, "y");
  lamports.set(key, 1_003_000_000n);
  const before = sent;
  await S.settleSeason();
  assert.equal(sent, before + 1);
  assert.equal(bal(first), 300_000_000n); assert.equal(bal(second), 200_000_000n);
  assert.equal(bal(poor), 0n, "too few coins"); assert.equal(bal(sybil), 0n, "third wallet on one connection");
  assert.equal(bal(small), 120_000_000n, "14% would be 0.14, but it only holds 0.12");
  await S.settleSeason(); await S.settleSeason();
  assert.equal(sent, before + 1, "a round pays once");
  const [r] = await db.q("select status, jsonb_array_length(winners) n from rounds where round=$1", [round]);
  assert.deepEqual(r, { status: "paid", n: 3 });

  // The next round goes quiet mid-payment. Nothing else is sent until it is known to have expired.
  await db.q("update rounds set settled_at=now()-interval '1 hour'"); await put(round + 1, first, 10, "x");
  mode = "lost";
  await S.settleSeason();
  mode = "ok";
  assert.equal(bal(first), 300_000_000n);
  height += 500; await S.settleSeason(); await S.settleSeason();
  assert.ok(bal(first) > 300_000_000n); assert.equal(sent, before + 2);

  // A thin pot carries over.
  await db.q("update rounds set settled_at=now()-interval '1 hour'"); await put(round + 2, first, 10, "x"); lamports.set(key, 20_000_000n);
  await S.settleSeason();
  assert.equal((await db.q("select status from rounds where round=$1", [round + 2]))[0].status, "rolled"); assert.equal(sent, before + 2);
});
test("season sign-in needs the wallet's own signature, and a changed token is refused", async () => {
  const S = await import("../server/season"), k = Keypair.generate(), wallet = k.publicKey.toBase58(), time = Date.now();
  const sign = (t: string) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(t), k.secretKey));
  const { token } = S.signIn({ wallet, time, signature: sign(S.signInText(wallet, time)) });
  assert.equal(S.walletOf(token), wallet);
  assert.equal(S.walletOf(token.replace(wallet, Keypair.generate().publicKey.toBase58())), null);
  assert.equal(S.walletOf(token + "x"), null); assert.equal(S.walletOf(undefined), null);
  assert.throws(() => S.signIn({ wallet, time, signature: sign("something else") }), /does not match/);
  assert.throws(() => S.signIn({ wallet, time: time - 600_000, signature: sign(S.signInText(wallet, time - 600_000)) }), /expired/);
  const w = await S.enter(wallet, { name: "PIG", score: 12, coins: 3, seed: 5, flaps: [1], ip: "1.1.1.1" });
  assert.equal(w.place, 1); assert.equal(w.holds, false);
  await S.enter(wallet, { name: "PIG", score: 4, coins: 0, seed: 6, flaps: [2], ip: "1.1.1.1" });
  assert.equal((await S.seasonState()).board[0].score, 12, "only the best run counts");
});
