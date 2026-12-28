import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CUTS, ago, mcap, pct, units } from "./lib";
import { useLive, useReceipts, type Live } from "./live";
import { templateById } from "../../shared/routes";

const SAID: Record<string, string> = { collect: "Collected", sweep: "Gathered", buy: "Bought back", burn: "Burned", pay: "Paid holders", deposit: "Added to pool", lock: "Locked pool shares", claim: "Claimed", draw: "Won in a draw", release: "Unlocked" };
export const say = (r: any, c: { symbol: string; quote_symbol: string; quote_decimals: number }) =>
  `${SAID[r.kind] ?? r.kind} ${r.asset === "coin" ? `${units(r.amount, 6)} $${c.symbol}` : r.asset === "lp" ? "" : `${units(r.amount, c.quote_decimals)} ${c.quote_symbol}`}`.trim();

export function SplitBar({ alloc }: { alloc: any }) {
  const on = CUTS.filter((c) => alloc[c.field] > 0);
  return <div className="split" role="img" aria-label={on.map((c) => `${c.name} ${pct(alloc[c.field])}`).join(", ")}>{on.map((c) => <i key={c.key} className={`r-${c.key}`} style={{ flexGrow: alloc[c.field] }} />)}</div>;
}
/** A stepped line, so the chart sits on the same grid as everything else. */
export function Spark({ points }: { points: number[] }) {
  const n = 40, W = 160, H = 44, u = 4;
  if (points.length < 2) return <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"><path d={`M0 ${H - u}h${W}v${u}h-${W}z`} className="flat" /></svg>;
  const src = Array.from({ length: n }, (_, i) => points[Math.round((i / (n - 1)) * (points.length - 1))]), lo = Math.min(...src), span = Math.max(...src) - lo || 1;
  const y = src.map((p) => Math.round(((H - u) * (1 - (p - lo) / span)) / u) * u);
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" aria-hidden="true" preserveAspectRatio="none">
      {y.map((v, i) => { const prev = y[Math.max(0, i - 1)], t = Math.min(v, prev), h = Math.max(u, Math.abs(v - prev)); return <g key={i}><rect x={i * u} y={v + u} width={u} height={H} className={i % 2 ? "ar" : "ar b"} /><rect x={i * u} y={t} width={u} height={h} className={i === n - 1 ? "tip" : "ln"} /></g>; })}
    </svg>
  );
}
/** Counts through to a new value instead of swapping it. */
function Num({ text }: { text: string }) {
  const [shown, setShown] = useState(text), was = useRef(text);
  useEffect(() => {
    if (was.current === text) return;
    was.current = text;
    let i = 0;
    const t = setInterval(() => { i++; setShown(i >= 8 ? text : [...text].map((c, k) => (/\d/.test(c) && k >= i / 2 ? String(Math.floor(Math.random() * 10)) : c)).join("")); if (i >= 8) clearInterval(t); }, 45);
    return () => { clearInterval(t); setShown(text); };
  }, [text]);
  return <>{shown}</>;
}
export function Card({ c, hit = 0, preview }: { c: any; hit?: number; preview?: boolean }) {
  const last = c.last, full = Math.round((c.progress ?? 0) * 20), up = c.change_24h > 0;
  const body = <>
    {hit > 0 && <span className="scan" key={hit} aria-hidden="true" />}
    <div className="chead">
      <span className="pic">{c.image ? <img src={c.image} alt="" loading="lazy" /> : <i />}</span>
      <span className="cname"><b>${c.symbol}</b><small>{c.name}</small></span>
      <span className="cage">{preview ? "Preview" : ago(c.launched_at)}</span>
    </div>
    <Spark points={c.spark ?? []} />
    <div className="cnum"><b>{preview ? "Not live yet" : <Num text={mcap(c)} />}</b>{c.change_24h != null && <em className={up ? "up" : "down"}>{up ? "+" : ""}{c.change_24h.toFixed(1)}%</em>}<small>{c.quote_symbol} pair</small></div>
    <SplitBar alloc={c.alloc} />
    <p className="routes">{CUTS.filter((k) => c.alloc[k.field] > 0).map((k) => <span key={k.key}><i className={`sw r-${k.key}`} />{k.key === "vault" ? templateById(c.alloc.vault?.template)?.name ?? "Vault" : k.name} {pct(c.alloc[k.field])}</span>)}</p>
    <div className="grad" role="img" aria-label={c.graduated ? "Graduated" : `${full * 5}% to graduation`}>{Array.from({ length: 20 }, (_, i) => <i key={i} className={i < full ? "f" : ""} />)}<small>{c.graduated ? "Graduated" : `${Math.round((c.progress ?? 0) * 100)}%`}</small></div>
    <p className="clast" key={last?.id ?? "none"}>{last ? <><span>{say(last, c)}</span><time>{ago(last.created_at)}</time></> : <span>{preview ? "Receipts will print here" : "No payouts yet"}</span>}</p>
  </>;
  return preview ? <div className="card frame">{body}</div> : <Link to={`/coin/${c.mint}`} data-key={c.mint} className={`card frame ${hit ? "hit" : ""}`}>{body}</Link>;
}

/** Slides cards to their new places when the order changes. */
export function useFlip(order: string) {
  const box = useRef<HTMLDivElement>(null), at = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const now = new Map<string, DOMRect>(), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const el of box.current?.querySelectorAll<HTMLElement>("[data-key]") ?? []) {
      const k = el.dataset.key!, r = el.getBoundingClientRect(), old = at.current.get(k);
      now.set(k, r);
      if (still || !el.animate) continue;
      if (!old) { if (at.current.size) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: "steps(4)" }); continue; }
      const dx = old.left - r.left, dy = old.top - r.top;
      if (Math.abs(dx) + Math.abs(dy) > 2 && Math.abs(dy) < 1600) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 420, easing: "steps(12)" });
    }
    at.current = now;
  }, [order]);
  return box;
}
/** Which cards just had a payout, and how many times. */
export function useHits() {
  const [hits, set] = useState<Record<string, number>>({});
  useReceipts(useCallback((e: Live[]) => set((h) => { const n = { ...h }; for (const r of e) n[r.mint] = (n[r.mint] ?? 0) + 1; return n; }), []));
  return hits;
}
export function Ticker() {
  const list = useLive();
  if (!list.length) return null;
  return <div className="ticker" aria-label="Latest payouts"><b>Live</b><div>{list.slice(0, 14).map((r) => <Link key={r.id} to={`/coin/${r.mint}`}><img src={r.image} alt="" width="18" height="18" /><i className={`sw r-${r.route === "collect" ? "none" : r.route}`} />{say(r, r)}<time>{ago(r.created_at)}</time></Link>)}</div></div>;
}
