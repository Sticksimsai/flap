import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CandlestickSeries, ColorType, createChart, type IChartApi, type ISeriesApi } from "lightweight-charts";
import { CUTS, ago, api, compact, ending, left, mcap, pct, price, short, units, useApi, type Cut } from "./lib";
import { Slip } from "./slip";
import { RouteScene, VaultScene } from "./pixels";
import { useHits } from "./card";
import { signAll, signAndSend, signMessage, useWallet } from "./wallet";
import { askWallet } from "./main";
import { templateById } from "../../shared/routes";

function Chart({ points }: { points: { t: number; price: number }[] }) {
  const el = useRef<HTMLDivElement>(null), chart = useRef<IChartApi | null>(null), series = useRef<ISeriesApi<"Candlestick"> | null>(null), first = useRef(true);
  const [mins, setMins] = useState(5);
  useEffect(() => {
    const c = createChart(el.current!, {
      autoSize: true, layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#7d9a87", fontFamily: "Martian Mono", fontSize: 10 },
      grid: { vertLines: { visible: false }, horzLines: { color: "#11231a" } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true },
    });
    chart.current = c;
    series.current = c.addSeries(CandlestickSeries, { upColor: "#1dff7a", downColor: "#0d4a26", wickUpColor: "#1dff7a", wickDownColor: "#0fa34a", borderVisible: false, priceFormat: { type: "custom", formatter: price as any, minMove: 1e-12 } });
    return () => c.remove();
  }, []);
  useEffect(() => { first.current = true; }, [mins]);
  useEffect(() => {
    const out = new Map<number, { time: any; open: number; high: number; low: number; close: number }>();
    let last = points[0]?.price ?? 0;
    for (const p of points) {
      const k = Math.floor(p.t / (mins * 60)) * mins * 60, b = out.get(k);
      if (b) { b.high = Math.max(b.high, p.price); b.low = Math.min(b.low, p.price); b.close = p.price; }
      else out.set(k, { time: k, open: last, high: Math.max(last, p.price), low: Math.min(last, p.price), close: p.price });
      last = p.price;
    }
    series.current?.setData([...out.values()]);
    if (first.current && out.size) { chart.current?.timeScale().fitContent(); first.current = false; }
  }, [points, mins]);
  return <div className="chartbox frame"><div className="tabs" role="group" aria-label="Candle length">{[1, 5, 60].map((m) => <button key={m} aria-pressed={mins === m} onClick={() => setMins(m)}>{m === 60 ? "1h" : `${m}m`}</button>)}</div><div className="chart" ref={el} />{!points.length && <p className="over">The chart starts with the first price reading.</p>}</div>;
}

function Trade({ c, ready }: { c: any; ready: boolean }) {
  const { account } = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy"), [amount, setAmount] = useState(""), [slip, setSlip] = useState("5"), [msg, setMsg] = useState<{ ok?: string; bad?: string; sig?: string }>({}), [busy, setBusy] = useState(false);
  const go = async () => {
    if (!account) return askWallet();
    setBusy(true); setMsg({});
    try {
      const t = await api("/trade", { mint: c.mint, wallet: account.address, side, amount, slippage: Number(slip) });
      const sig = await signAndSend(t.tx);
      setMsg({ ok: `Sent. You should get about ${side === "buy" ? `${units(t.out, 6)} $${c.symbol}` : `${units(t.out, c.quote_decimals)} ${c.quote_symbol}`}.`, sig });
    } catch (e: any) { setMsg({ bad: /reject|denied|cancel/i.test(e.message) ? "You cancelled in your wallet." : e.message }); }
    setBusy(false);
  };
  return (
    <div className="panel trade frame">
      <div className="tabs wide" role="group" aria-label="Side"><button aria-pressed={side === "buy"} onClick={() => setSide("buy")}>Buy</button><button aria-pressed={side === "sell"} onClick={() => setSide("sell")}>Sell</button></div>
      <label>Amount in {side === "buy" ? c.quote_symbol : `$${c.symbol}`}<input className="amount" inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label>Slippage limit, %<input inputMode="decimal" value={slip} onChange={(e) => setSlip(e.target.value)} /></label>
      <button className="btn big" disabled={busy || !ready || (Boolean(account) && !(Number(amount) > 0))} onClick={go}>{!ready ? "Not connected to Solana" : !account ? "Connect wallet" : busy ? "Check your wallet" : side === "buy" ? "Buy" : "Sell"}</button>
      {msg.ok && <p className="good" role="status">{msg.ok} <a href={`https://solscan.io/tx/${msg.sig}`} target="_blank" rel="noreferrer">See it on Solscan</a></p>}
      {msg.bad && <p className="err" role="alert">{msg.bad}</p>}
    </div>
  );
}

const WORDS: Record<string, string> = { collect: "Tax collected", sweep: "Tax gathered", buy: "Bought the coin", burn: "Burned", pay: "Paid holders", deposit: "Added to the pool", lock: "Pool shares burned", claim: "Giveaway claimed", draw: "Draw won", release: "Time lock paid out" };
const amountOf = (r: any, c: any) => r.asset === "coin" ? `${units(r.amount, 6)} $${c.symbol}` : r.asset === "lp" ? `${units(r.amount, 9)} pool shares` : `${units(r.amount, c.quote_decimals)} ${c.quote_symbol}`;

function VaultPanel({ c, ready, reload }: { c: any; ready: boolean; reload: () => void }) {
  const { account } = useWallet(), t = templateById(c.alloc.vault.template)!, row = c.alloc.vault.rows[0];
  const [now, setNow] = useState(Date.now()), [msg, setMsg] = useState<{ ok?: string; bad?: string }>({}), [busy, setBusy] = useState(false);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const bal = `${units(c.vault.balances.vault ?? 0, c.quote_decimals)} ${c.quote_symbol}`, wait = (c.vault.nextClaim ?? 0) - now;
  const claim = async () => {
    if (!account) return askWallet();
    setBusy(true); setMsg({});
    try {
      const time = Date.now();
      const signature = await signMessage(`Claim from the $${c.symbol} giveaway\nCoin: ${c.mint}\nWallet: ${account.address}\nTime: ${time}`);
      const r = await api("/claim", { mint: c.mint, wallet: account.address, time, signature });
      setMsg({ ok: `${units(r.amount, c.quote_decimals)} ${c.quote_symbol} is in your wallet.` }); reload();
    } catch (e: any) { setMsg({ bad: /reject|denied|cancel/i.test(e.message) ? "You cancelled in your wallet." : e.message }); }
    setBusy(false);
  };
  return (
    <div className="panel frame">
      <VaultScene id={t.id} /><h2>{t.name} vault</h2><p>{t.summary}</p>
      {t.id === "season" ? <Link to="/season" className="btn big">See the season pot</Link> : t.id === "split" ? <ul className="plain">{c.alloc.vault.rows.map((r: any) => <li key={r.wallet}><span className="mono">{short(r.wallet)}</span><b>{r.share}%</b></li>)}</ul> : <p className="figure">{bal}<small>In the vault</small></p>}
      {t.id === "giveaway" && <>
        <p>Up to {row.maxReward} {c.quote_symbol} each, once per wallet. You need {Number(row.minHold).toLocaleString("en")} ${c.symbol}.</p>
        <button className="btn big" disabled={busy || !ready || wait > 0} onClick={claim}>{wait > 0 ? `Next claim in ${left(wait)}` : busy ? "Claiming" : account ? "Claim" : "Connect wallet to claim"}</button>
        {msg.ok && <p role="status">{msg.ok}</p>}{msg.bad && <p role="alert"><b>{msg.bad}</b></p>}
      </>}
      {t.id === "draw" && <><p>{c.vault.drawSlot ? `Entries are closed. Block ${Number(c.vault.drawSlot).toLocaleString("en")} picks the winner.` : c.vault.nextDraw ? `Next draw in ${left(new Date(c.vault.nextDraw).getTime() - now)}.` : "The first round starts shortly."} Hold {Number(row.minHold).toLocaleString("en")} ${c.symbol} to be in.</p><a href={`/api/coins/${c.mint}/draws`} target="_blank" rel="noreferrer">Entries and results</a></>}
      {t.id === "timelock" && <p>Opens {new Date(Number(row.unlock) * 1000).toLocaleString()} and pays <span className="mono">{short(row.wallet)}</span>.</p>}
    </div>
  );
}

export function Coin({ status }: { status: any }) {
  const { mint } = useParams(), { account } = useWallet(), ready = Boolean(status?.trading);
  const { data: c, error, reload } = useApi<any>(`/coins/${mint}`, 15_000);
  const { data: mine } = useApi<any>(account && c?.alloc.holdersBps ? `/coins/${mint}/wallet/${account.address}` : null, 30_000);
  const [copied, setCopied] = useState(false), [lock, setLock] = useState(""), hits = useHits();
  useEffect(() => { if (c && hits[c.mint]) reload(); }, [c && hits[c.mint]]);
  if (error && !c) return <section className="empty"><h1>{error}</h1><div className="row"><Link className="btn" to="/">See all coins</Link><Link className="btn ghost" to="/play">Fly the pig instead</Link></div></section>;
  if (!c) return <section className="empty" aria-busy="true"><p>Loading</p></section>;
  const shares = Object.fromEntries(CUTS.map((k) => [k.key, c.alloc[k.field]])) as Record<Cut, number>;
  const sum = (route: string, kind: string) => c.totals.find((t: any) => t.route === route && t.kind === kind);
  const outcome: Record<Cut, string> = {
    wallet: `Paid to ${short(c.alloc.wallet || c.creator)}`,
    burn: `${units(sum("burn", "burn")?.amount ?? 0, 6)} $${c.symbol} burned`,
    holders: `${units(sum("holders", "pay")?.amount ?? 0, c.quote_decimals)} ${c.quote_symbol} paid out`,
    liquidity: c.graduated ? `${units(sum("liquidity", "deposit")?.amount ?? 0, c.quote_decimals)} ${c.quote_symbol} added` : `${units(c.vault.balances.liquidity ?? 0, c.quote_decimals)} ${c.quote_symbol} waiting for graduation`,
    vault: `${templateById(c.alloc.vault?.template)?.name ?? ""} vault`,
  };
  const finish = async () => {
    if (!account) return askWallet();
    try {
      setLock("Check your wallet");
      const b = await api("/launch/lock", { mint: c.mint, wallet: account.address });
      const [tx] = await signAll([b.steps[0].tx]);
      setLock("Locking");
      await api("/launch/submit", { id: b.id, index: 1, tx, lastValidBlockHeight: b.lastValidBlockHeight });
      setLock(""); reload();
    } catch (e: any) { setLock(e.message); }
  };
  const fee = c.shares?.find((x: any) => x.route === "platform")?.bps ?? 0;
  return (
    <>
      {c.sample && ready && <p className="notice">This is a sample coin with made-up numbers.</p>}
      {c.status === "unlocked" && <div className="notice warn"><b>This coin's tax isn't locked.</b> It still goes to the creator, and the split below isn't in force. {account?.address === c.creator && <button className="btn" onClick={finish}>Lock the tax</button>} {lock}</div>}
      <section className="coinhead frame">
        <img src={c.image} alt="" width="84" height="84" />
        <div><h1>${c.symbol}</h1><p>{c.name}{c.links?.x && <> · <a href={c.links.x} target="_blank" rel="noreferrer nofollow">X</a></>}{c.links?.telegram && <> · <a href={c.links.telegram} target="_blank" rel="noreferrer nofollow">Telegram</a></>}{c.links?.website && <> · <a href={c.links.website} target="_blank" rel="noreferrer nofollow">Website</a></>}</p>
          <button className="ca mono" onClick={() => navigator.clipboard.writeText(c.mint).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? "Copied" : <>{ending(c.mint)[0]}<b>{ending(c.mint)[1]}</b></>}</button></div>
        <dl className="stats"><div><dt>Market cap</dt><dd>{mcap(c)}</dd></div><div><dt>Price, {c.quote_symbol}</dt><dd>{price(c.price)}</dd></div><div><dt>Tax</dt><dd>{c.tax_bps ? pct(c.tax_bps) : "Pump.fun rate"}</dd></div><div><dt>{c.graduated ? "Status" : "To graduation"}</dt><dd>{c.graduated ? "Graduated" : `${Math.round((c.progress ?? 0) * 100)}%`}</dd></div></dl>
      </section>
      <div className="cols">
        <div>
          <Chart points={c.prices} />
          <section className="where">
            <h2>Where the tax goes</h2>
            <Slip shares={shares} />
            <div className="tiles">{CUTS.filter((k) => shares[k.key] > 0).map((k) => <div key={k.key} className="tile frame"><RouteScene k={k.key} pulse={hits[c.mint] ?? 0} /><h3>{k.name} <b>{pct(shares[k.key])}</b></h3><p>{outcome[k.key]}</p></div>)}</div>
            <p className="fine">{c.status === "live" ? "Locked on Pump.fun, so the creator can't change it. " : ""}{fee > 0 ? `The split is of what is left after Flappy's fee, ${c.tax_bps ? `${pct((fee * c.tax_bps) / 10_000)} of each trade` : `${pct(fee)} of the tax`}. ` : ""}{units(sum("collect", "collect")?.amount ?? 0, c.quote_decimals)} {c.quote_symbol} collected so far, {units(c.vault.pending, c.quote_decimals)} {c.quote_symbol} waiting to be.</p>
          </section>
          <section>
            <h2>Receipts</h2>
            {!c.receipts.length ? <div className="empty small"><p>Nothing yet. The first receipt prints once enough tax has built up.</p></div> :
              <ol className="ledger">{c.receipts.map((r: any) => (
                <li key={r.id} className={r.status}>
                  <i className={`sw r-${r.route === "collect" ? "none" : r.route}`} /><span>{WORDS[r.kind] ?? r.kind}{r.kind === "pay" || r.kind === "collect" ? <small>{r.recipients} {r.recipients === 1 ? "wallet" : "wallets"}</small> : r.note && <small className="break">{r.kind === "claim" ? short(r.note) : r.note}</small>}</span>
                  <b>{amountOf(r, c)}</b><time>{ago(r.created_at)}</time>{r.sig ? <a href={`https://solscan.io/tx/${r.sig}`} target="_blank" rel="noreferrer">{r.status === "pending" ? "Settling" : "View"}</a> : <span className="muted">Sample</span>}
                </li>))}</ol>}
          </section>
        </div>
        <aside>
          <Trade c={c} ready={ready && !c.sample} />
          {c.alloc.holdersBps > 0 && <div className="panel frame"><h2>Holder payouts</h2>
            {account && mine ? <p className="figure">{units(mine.paid, c.quote_decimals)} {c.quote_symbol}<small>Paid to you so far{Number(mine.owed) > 0 ? `, ${units(mine.owed, c.quote_decimals)} building up` : ""}</small></p> : <p className="figure">{units(sum("holders", "pay")?.amount ?? 0, c.quote_decimals)} {c.quote_symbol}<small>Paid to holders so far</small></p>}
            <p>Hold at least {compact(c.alloc.minHold)} ${c.symbol} and payouts arrive by themselves. Small amounts build up until they're worth sending.</p></div>}
          {c.alloc.vaultBps > 0 && <VaultPanel c={c} ready={ready && !c.sample} reload={reload} />}
          {c.description && <div className="panel frame"><h2>About</h2><p>{c.description}</p></div>}
        </aside>
      </div>
    </>
  );
}
