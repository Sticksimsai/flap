import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ago, compact, mcap, units, useApi } from "./lib";
import { Machine } from "./slip";
import { Card, SplitBar, useFlip, useHits } from "./card";
import { useReceipts } from "./live";

export function Home() {
  const [sort, setSort] = useState("live"), [text, setText] = useState(""), [view, setView] = useState<"cards" | "list">("cards"), go = useNavigate();
  const { data, error, reload } = useApi<any[]>(`/coins?sort=${sort}&q=${encodeURIComponent(text)}`, 15_000);
  useReceipts(useCallback(() => reload(), []));
  const hits = useHits(), box = useFlip(`${view}:${data?.map((c) => c.mint).join() ?? ""}`);
  return (
    <>
      <section className="hero">
        <div className="pitch">
          <h1>Every trade is taxed. Choose what the tax does.</h1>
          <p>Launch on Pump.fun and split the creator fee between burns, holders, liquidity and vaults. The split locks when the coin goes live.</p>
          <div className="row"><Link to="/launch" className="btn big">Launch a coin</Link><Link to="/vaults" className="btn big ghost">See the vaults</Link></div>
        </div>
        <Machine />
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
