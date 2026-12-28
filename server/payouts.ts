/** The arithmetic behind payouts. No network or database, so it can be tested on its own. */
import { createHash } from "node:crypto";

/** Shares `pool` by weight, rounding down. The remainder stays in the vault for next time. */
export function shareOut(pool: bigint, weights: Map<string, bigint>): Map<string, bigint> {
  let total = 0n;
  for (const w of weights.values()) total += w;
  const out = new Map<string, bigint>();
  if (total === 0n || pool <= 0n) return out;
  for (const [k, w] of weights) {
    const v = (pool * w) / total;
    if (v > 0n) out.set(k, v);
  }
  return out;
}

/**
 * Picks a winner from a block hash, weighted by balance. Entrants are put in address
 * order first, so anyone with the same snapshot and block gets the same winner.
 */
export function pickWinner(blockhash: string, mint: string, entrants: Map<string, bigint>) {
  const list = [...entrants].sort(([a], [b]) => (a < b ? -1 : 1));
  const total = list.reduce((s, [, w]) => s + w, 0n);
  if (total === 0n) return null;
  const snapshot = createHash("sha256").update(list.map(([a, w]) => `${a}:${w}`).join("\n")).digest("hex").slice(0, 16);
  let at = BigInt("0x" + createHash("sha256").update(`${blockhash}:${mint}`).digest("hex")) % total;
  for (const [a, w] of list) {
    if (at < w) return { winner: a, snapshot, entrants: list.length };
    at -= w;
  }
  return null;
}
