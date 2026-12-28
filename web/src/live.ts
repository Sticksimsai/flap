import { useEffect, useSyncExternalStore } from "react";
import { api } from "./lib";
export type Live = { id: number; mint: string; symbol: string; image: string; route: string; kind: string; amount: string; asset: string; quote_symbol: string; quote_decimals: number; recipients: number; created_at: string };
let list: Live[] = [], top = 0, beats = 0;
const subs = new Set<() => void>(), ears = new Set<(e: Live[]) => void>();
/** One poll for the whole page. New receipts are handed to anything listening. */
async function poll() {
  if (document.hidden) return;
  const rows = await api<Live[]>("/live").catch(() => null);
  if (!rows?.length) return;
  const fresh = top ? rows.filter((r) => r.id > top) : [];
  top = Math.max(top, rows[0].id);
  if (!list.length || fresh.length) { list = rows; if (fresh.length) beats++; subs.forEach((f) => f()); }
  if (fresh.length) ears.forEach((f) => f(fresh));
}
let timer: ReturnType<typeof setInterval> | undefined;
const sub = (f: () => void) => { subs.add(f); if (!timer) { void poll(); timer = setInterval(poll, 4000); } return () => { subs.delete(f); if (!subs.size) { clearInterval(timer); timer = undefined; } }; };
export const useLive = () => useSyncExternalStore(sub, () => list);
export const useBeat = () => useSyncExternalStore(sub, () => beats);
export function useReceipts(fn: (e: Live[]) => void) {
  useEffect(() => { ears.add(fn); return () => void ears.delete(fn); }, [fn]);
}
