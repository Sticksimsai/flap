import { useEffect, useState } from "react";
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  if (import.meta.env.VITE_PREVIEW) return (await import("./preview")).answer(path, body) as T;
  let r: Response;
  try { r = await fetch(`/api${path}`, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("We couldn't reach the server. Check your connection."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Something went wrong. Try again.");
  return j;
}
/** Loads, then keeps itself fresh while the tab is visible. */
export function useApi<T = any>(path: string | null, every = 0) {
  const [data, setData] = useState<T | null>(null), [error, setError] = useState(""), [n, again] = useState(0);
  useEffect(() => { setData(null); }, [path]);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const go = () => api<T>(path).then((d) => { if (live) { setData(d); setError(""); } }, (e) => live && setError(e.message));
    void go();
    const t = every ? setInterval(() => { if (!document.hidden) void go(); }, every) : 0;
    return () => { live = false; clearInterval(t); };
  }, [path, every, n]);
  return { data, error, reload: () => again((x) => x + 1) };
}
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
/** Splits an address so a "flappy" ending can be shown in full. */
export const ending = (a: string) => (/flappy$/i.test(a) ? [`${a.slice(0, 4)}…`, a.slice(-6)] : [short(a), ""]);
export const compact = (n: number) => n >= 1000 ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(n) : n >= 1 ? n.toFixed(2).replace(/\.00$/, "") : n === 0 ? "0" : Number(n.toPrecision(3)).toString().includes("e") ? "<0.000001" : String(Number(n.toPrecision(3)));
export const units = (raw: string | number, decimals: number) => compact(Number(raw) / 10 ** decimals);
export const pct = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
export function price(n: number | null | undefined) {
  if (!n) return "–";
  if (n >= 0.001) return Number(n.toPrecision(4)).toString();
  const zeros = -Math.floor(Math.log10(n)) - 1;
  const sub = String(zeros).split("").map((d) => "₀₁₂₃₄₅₆₇₈₉"[+d]).join("");
  return `0.0${sub}${Math.round(n * 10 ** (zeros + 4)).toString().slice(0, 4)}`;
}
export function ago(t: string | number | Date) {
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}
export function left(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
export const mcap = (c: any) => c.mcap_usd ? `$${compact(c.mcap_usd)}` : c.mcap ? `${compact(c.mcap)} ${c.quote_symbol}` : "–";
export type Cut = "wallet" | "burn" | "holders" | "liquidity" | "vault";
export const CUTS: { key: Cut; field: "walletBps" | "burnBps" | "holdersBps" | "liquidityBps" | "vaultBps"; name: string; does: string }[] = [
  { key: "wallet", field: "walletBps", name: "Creator", does: "Paid straight to your wallet by Pump.fun." },
  { key: "burn", field: "burnBps", name: "Burn", does: "Buys the coin and destroys it." },
  { key: "holders", field: "holdersBps", name: "Holders", does: "Paid to holders in the pair token, by how much they hold." },
  { key: "liquidity", field: "liquidityBps", name: "Liquidity", does: "Added to the PumpSwap pool for good, once the coin graduates." },
  { key: "vault", field: "vaultBps", name: "Vault", does: "Follows the rules of a template you pick." },
];
