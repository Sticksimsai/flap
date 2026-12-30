import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CUTS, ago, compact, mcap, units, useApi, type Cut } from "./lib";
import { Machine, type Shares } from "./slip";
import { Card, SplitBar, useFlip, useHits } from "./card";
import { useReceipts } from "./live";

const SAYS: Record<Cut, string> = { wallet: "pays you.", burn: "burns.", holders: "pays holders.", liquidity: "adds liquidity.", vault: "fills vaults." };
/** Steps through "works." and then each route that is switched on. */
function useJob(shares: Shares): [Cut | null, (k: Cut) => void] {
  const [job, setJob] = useState<Cut | null>(null), [jumps, setJumps] = useState(0), live = useRef(shares);
  live.current = shares;
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (document.hidden) return;
      setJob((j) => { const on = CUTS.map((c) => c.key).filter((k) => live.current[k] > 0), all: (Cut | null)[] = [null, ...on]; return all[(all.indexOf(j) + 1) % all.length]; });
    }, 2300);
    return () => clearInterval(t);
  }, [jumps]);
  return [job && shares[job] > 0 ? job : null, (k) => { setJob(k); setJumps((n) => n + 1); }];
}
function Headline({ job }: { job: Cut | null }) {
  const word = job ? SAYS[job] : "works.";
  return (
    <h1 aria-label="Tax that works."><span aria-hidden="true">Tax that</span>
      <span aria-hidden="true" key={word} className={`job j-${job ?? "all"}`}>{[...word].map((c, i) => <i key={i} style={{ "--i": i } as any}>{c === " " ? "\u00a0" : c}</i>)}</span></h1>
  );
}

export function Home() {
  const [shares, setShares] = useState<Shares>({ wallet: 1500, burn: 2500, holders: 2500, liquidity: 1500, vault: 2000 });
  const [job, visit] = useJob(shares);
  const [sort, setSort] = useState("live"), [text, setText] = useState(""), [view, setView] = useState<"cards" | "list">("cards"), go = useNavigate();
  const { data, error, reload } = useApi<any[]>(`/coins?sort=${sort}&q=${encodeURIComponent(text)}`, 15_000);
  useReceipts(useCallback(() => reload(), []));
  const hits = useHits(), box = useFlip(`${view}:${data?.map((c) => c.mint).join() ?? ""}`);
  return (
    <>
      <section className="hero">
        <div className="pitch">
          <Headline job={job} />
          <p>Every trade on your coin pays a small tax. Switch on what it should do, then launch on Pump.fun.</p>
          <div className="row"><Link to="/launch" state={{ shares }} className="btn huge">Launch with this split</Link><Link to="/docs" className="more">How it works</Link></div>
        </div>
        <Machine shares={shares} setShares={setShares} hot={job} visit={visit} />
      </section>
      <section>
        <div className="bar">
          <h2>Coins</h2>
          <div className="tabs" role="group" aria-label="Sort by">{[["live", "Just paid"], ["new", "Newest"], ["mcap", "Market cap"], ["volume", "Volume"]].map(([k, l]) => <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>{l}</button>)}</div>
          <input type="search" placeholder="Name, ticker or address" aria-label="Search coins" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="tabs" role="group" aria-label="Layout">{(["cards", "list"] as const).map((v) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v === "cards" ? "Cards" : "List"}</button>)}</div>
        </div>
        {error && <p className="err">{error}</p>}
        {data && !data.length && <div className="empty"><h3>{text ? "No coin matches that" : "No coins yet"}</h3><p>{text ? "Try the ticker or paste the full address." : "The first one launched here will show up on this board."}</p></div>}
        <div ref={box}>
          {data && data.length > 0 && (view === "cards" ? <div className="cards">{data.map((c) => <Card key={c.mint} c={c} hit={hits[c.mint] ?? 0} />)}</div> : (
            <div className="scroll"><table className="board">
              <thead><tr><th>Coin</th><th>Tax split</th><th className="num">Tax so far</th><th className="num">Market cap</th><th className="num">24h</th><th className="num hide-s">Volume</th><th className="num hide-s">Age</th></tr></thead>
              <tbody>{data.map((c) => (
                <tr key={c.mint} data-key={c.mint} onClick={() => go(`/coin/${c.mint}`)}>
                  <td><Link to={`/coin/${c.mint}`} className="who" onClick={(e) => e.stopPropagation()}><img src={c.image} alt="" width="40" height="40" loading="lazy" /><span><b>${c.symbol}</b><small>{c.name}</small></span></Link></td>
                  <td className="splitcell"><SplitBar alloc={c.alloc} /></td>
                  <td className="num">{units(c.collected, c.quote_decimals)} {c.quote_symbol}</td><td className="num">{mcap(c)}</td>
                  <td className={`num ${c.change_24h > 0 ? "up" : c.change_24h < 0 ? "down" : ""}`}>{c.change_24h == null ? "–" : `${c.change_24h > 0 ? "+" : ""}${c.change_24h.toFixed(1)}%`}</td>
                  <td className="num hide-s">{c.volume_24h ? `$${compact(c.volume_24h)}` : "–"}</td><td className="num hide-s">{ago(c.launched_at)}</td>
                </tr>))}</tbody></table></div>))}
        </div>
      </section>
    </>
  );
}
