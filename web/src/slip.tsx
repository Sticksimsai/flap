import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CUTS, pct, type Cut } from "./lib";
import { Pixels, feed, machine, machineScene } from "./pixels";
import { useReceipts } from "./live";

export type Shares = Record<Cut, number>;
/** The split as one bar. Drag a handle, or focus it and use the arrow keys. */
export function Slip({ shares, onChange }: { shares: Shares; onChange?: (s: Shares) => void }) {
  const box = useRef<HTMLDivElement>(null), on = CUTS.filter((c) => shares[c.key] > 0);
  const drag = useRef<{ a: Cut; b: Cut; x: number; from: number; sum: number } | null>(null);
  const put = (a: Cut, b: Cut, sum: number, value: number) => { const v = Math.max(100, Math.min(sum - 100, Math.round(value / 100) * 100)); onChange?.({ ...shares, [a]: v, [b]: sum - v }); };
  const down = (a: Cut, b: Cut) => (e: PointerEvent<HTMLButtonElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { a, b, x: e.clientX, from: shares[a], sum: shares[a] + shares[b] }; };
  const move = (e: PointerEvent) => { const d = drag.current; if (d && box.current) put(d.a, d.b, d.sum, d.from + ((e.clientX - d.x) / box.current.offsetWidth) * 10_000); };
  const key = (a: Cut, b: Cut) => (e: KeyboardEvent) => {
    const step = { ArrowLeft: -100, ArrowDown: -100, ArrowRight: 100, ArrowUp: 100, PageDown: -1000, PageUp: 1000 }[e.key];
    if (!step) return;
    e.preventDefault(); put(a, b, shares[a] + shares[b], shares[a] + step);
  };
  return (
    <div className="slip" ref={box}>
      {on.map((c, i) => (
        <div key={c.key} className={`seg r-${c.key} ${shares[c.key] < 1400 ? "thin" : ""}`} style={{ flexGrow: shares[c.key] }}>
          <span className="plate"><b>{pct(shares[c.key])}</b>{c.name}</span>
          {onChange && i < on.length - 1 && <button type="button" className="grip" role="slider" aria-label={`Split between ${c.name} and ${on[i + 1].name}`}
            aria-valuemin={1} aria-valuemax={(shares[c.key] + shares[on[i + 1].key]) / 100 - 1} aria-valuenow={shares[c.key] / 100} aria-valuetext={`${c.name} ${pct(shares[c.key])}`}
            onPointerDown={down(c.key, on[i + 1].key)} onPointerMove={move} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} onKeyDown={key(c.key, on[i + 1].key)} />}
        </div>))}
    </div>
  );
}
/** Turns a route on or off, moving its share to or from the biggest one. */
export function flip(s: Shares, k: Cut): Shares {
  const rest = CUTS.filter((c) => c.key !== k && s[c.key] > 0);
  if (!rest.length) return s;
  const big = rest.reduce((a, b) => (s[b.key] > s[a.key] ? b : a)).key;
  if (s[k]) return { ...s, [big]: s[big] + s[k], [k]: 0 };
  const half = Math.floor(s[big] / 200) * 100;
  return half < 100 ? s : { ...s, [big]: s[big] - half, [k]: half };
}

const TRADES: [string, number][] = [["Buy", 12.4], ["Sell", 3.1], ["Buy", 40], ["Buy", 0.8], ["Sell", 7.6]];
/** `hot` is the route the pig is serving, or null while it takes in the next trade. */
export function Machine({ shares, setShares, hot, visit }: { shares: Shares; setShares: (s: Shares) => void; hot: Cut | null; visit: (k: Cut) => void }) {
  const m = useMemo(machine, []), live = useRef(shares), [n, setN] = useState(0), first = useRef(true);
  live.current = shares;
  const scene = useMemo(() => machineScene(m, () => live.current), [m]);
  const [side, size] = TRADES[n % TRADES.length], tax = size / 100;
  useEffect(() => { m.next = hot; if (hot) return; if (first.current) first.current = false; else setN((x) => x + 1); }, [hot, m]);
  useEffect(() => { m.tax = tax; feed(m, 3 + Math.round(Math.sqrt(size))); }, [n, m]);
  useReceipts(useCallback(() => feed(m, 2), [m]));
  return (
    <div className="machine frame">
      <p className="intake" key={n}><span>Example</span>{side} {size} SOL<b>Tax {tax.toFixed(3)} SOL</b></p>
      <Pixels scene={scene} cell={4} className="machinepix" label="The Flappy pig catches the tax from a trade, then flies each route its share" />
      <div className="bins" role="group" aria-label="Switch routes on and off">
        {CUTS.map((c) => <button key={c.key} type="button" className={hot === c.key ? "hot" : ""} aria-pressed={shares[c.key] > 0} onClick={() => { const next = flip(shares, c.key); setShares(next); if (next[c.key]) visit(c.key); }}>
          <span><i className="led" />{c.name}</span><b>{shares[c.key] ? pct(shares[c.key]) : "Off"}</b><small>{shares[c.key] ? `${((tax * shares[c.key]) / 10_000).toFixed(3)}` : "–"}{shares[c.key] > 0 && <i> SOL</i>}</small></button>)}
      </div>
    </div>
  );
}
