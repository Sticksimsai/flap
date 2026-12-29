import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { apportion, checkAllocation, lowestTax, platformShare, toShareholders, type Allocation, type RouteKind } from "../shared/routes";
import { pickWinner, shareOut } from "../server/payouts";

const addr = () => Keypair.generate().publicKey.toBase58();
const base = (p: Partial<Allocation> = {}): Allocation => ({ wallet: addr(), walletBps: 10_000, burnBps: 0, holdersBps: 0, liquidityBps: 0, vaultBps: 0, minHold: 1, vault: null, ...p });
const vaults = Object.fromEntries((["burn", "holders", "liquidity", "vault"] as RouteKind[]).map((k) => [k, addr()])) as Record<RouteKind, string>;
const total = (s: { bps: number }[]) => s.reduce((a, b) => a + b.bps, 0);

test("shares always total 10,000 with no zeros, for any split and platform cut", () => {
  for (let i = 0; i < 500; i++) {
    const [a, b, c, d] = apportion(10_000, [Math.random() + 0.01, Math.random() + 0.01, Math.random() + 0.01, Math.random() + 0.01]);
    const n = 1 + (i % 4), parts = apportion(10_000, Array.from({ length: n }, () => Math.random() + 0.05));
    const al = base({ walletBps: a, burnBps: b, holdersBps: c, vaultBps: d, vault: { template: "split", rows: parts.map((p) => ({ wallet: addr(), share: String(p / 100) })) } });
    assert.equal(checkAllocation(al), null);
    const s = toShareholders(al, (k) => vaults[k], { wallet: addr(), bps: i % 2000 });
    assert.equal(total(s), 10_000);
    assert.ok(s.every((x) => x.bps > 0));
    assert.equal(new Set(s.map((x) => x.address)).size, s.length);
  }
});
test("a wallet used twice becomes one shareholder, since Pump.fun rejects duplicates", () => {
  const w = addr();
  const s = toShareholders(base({ wallet: w, walletBps: 5000, vaultBps: 5000, vault: { template: "split", rows: [{ wallet: w, share: "50" }, { wallet: addr(), share: "50" }] } }), (k) => vaults[k]);
  assert.equal(s.length, 2);
  assert.equal(s.find((x) => x.address === w)!.bps, 7500);
});
test("more than 10 recipients is refused", () => {
  const rows = apportion(10_000, Array(10).fill(1)).map((b) => ({ wallet: addr(), share: String(b / 100) }));
  assert.throws(() => toShareholders(base({ walletBps: 5000, vaultBps: 5000, vault: { template: "split", rows } }), (k) => vaults[k]), /10 recipients/);
});
test("bad allocations are explained", () => {
  assert.match(checkAllocation(base({ walletBps: 9000 }))!, /100%/);
  assert.match(checkAllocation(base({ wallet: "x" }))!, /wallet/);
  assert.match(checkAllocation(base({ walletBps: 0, vaultBps: 10_000 }))!, /template/);
  assert.match(checkAllocation(base({ walletBps: 0, vaultBps: 10_000, vault: { template: "timelock", rows: [{ wallet: addr(), unlock: "100" }] } }))!, /future/);
  assert.match(checkAllocation(base({ walletBps: 0, vaultBps: 10_000, vault: { template: "giveaway", rows: [{ maxReward: "abc", cooldown: "1", minHold: "1" }] } }))!, /number/);
});
test("payouts never exceed the pool", () => {
  for (let i = 0; i < 200; i++) {
    const pool = BigInt(Math.floor(Math.random() * 1e12));
    const w = new Map(Array.from({ length: 50 }, (_, k) => [String(k), BigInt(Math.floor(Math.random() * 1e15))]));
    const sum = [...shareOut(pool, w).values()].reduce((a, b) => a + b, 0n);
    assert.ok(sum <= pool && pool - sum <= 50n);
  }
});
test("a draw repeats exactly, ignores list order, and follows balance", () => {
  const e = new Map([["b", 1n], ["a", 3n]]), f = new Map([["a", 3n], ["b", 1n]]);
  assert.deepEqual(pickWinner("hash", "mint", e), pickWinner("hash", "mint", f));
  let a = 0;
  for (let i = 0; i < 4000; i++) if (pickWinner(`h${i}`, "m", e)!.winner === "a") a++;
  assert.ok(a > 2850 && a < 3150, `a won ${a} of 4000, expected about 3000`);
  assert.equal(pickWinner("h", "m", new Map()), null);
});
test("the platform gets 0.5% of every trade at any tax rate, and a fixed share on SOL pairs", () => {
  const fee = { tradeBps: 50, setRateShareBps: 1000 };
  assert.equal(platformShare(500, fee), 1000);
  assert.equal(lowestTax(fee), 100);
  for (let tax = 100; tax <= 1000; tax++) {
    const s = toShareholders(base(), (k) => vaults[k], { wallet: addr(), bps: platformShare(tax, fee) });
    const got = (tax * s.find((x) => x.route === "platform")!.bps) / 10_000;
    assert.ok(Math.abs(got - 50) <= 0.05, `${tax}: ${got}`);
    assert.equal(total(s), 10_000);
  }
  assert.equal(platformShare(null, fee), 1000);
  assert.equal(platformShare(500, { tradeBps: 0, setRateShareBps: 0 }), 0);
});
