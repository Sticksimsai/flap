/** The season: one pot for the whole launchpad, paid to the round's best pilots every few hours. */
/** Percent of the pot for each place. An empty place stays in the pot for the next round. */
export const PRIZES = [30, 20, 14, 10, 8, 6, 4, 3, 3, 2];
const WEEK = 7 * 86_400_000, FIRST = Date.UTC(2026, 11, 28);
export const roundAt = (now: number, hours: number) => { const len = hours * 3_600_000, start = Math.floor(now / len) * len; return { start, end: start + len }; };
/** Seasons run Monday to Monday, UTC. */
export const seasonAt = (now: number) => { const n = Math.max(0, Math.floor((now - FIRST) / WEEK)); return { number: n + 1, start: FIRST + n * WEEK, end: FIRST + (n + 1) * WEEK }; };

export type Entry = { wallet: string; score: number; ip: string; held: bigint };
export type Winner = { wallet: string; score: number; place: number; amount: bigint };
/**
 * Works out who gets what. Entries come best first. A wallet needs `least` worth of coins to place, can never win more
 * than it holds, and only two entries from one connection can place, so spreading over many wallets doesn't pay.
 */
export function placings(pot: bigint, entries: Entry[], least: bigint, smallest: bigint): Winner[] {
  const out: Winner[] = [], seen = new Map<string, number>();
  for (const e of entries) {
    if (out.length === PRIZES.length) break;
    if (e.held < least || (e.ip && (seen.get(e.ip) ?? 0) >= 2)) continue;
    seen.set(e.ip, (seen.get(e.ip) ?? 0) + 1);
    const prize = (pot * BigInt(PRIZES[out.length])) / 100n;
    out.push({ wallet: e.wallet, score: e.score, place: out.length + 1, amount: prize < e.held ? prize : e.held });
  }
  return out.filter((w) => w.amount >= smallest);
}
