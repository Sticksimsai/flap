import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ago, left, short, units, useApi } from "./lib";
import { useWallet } from "./wallet";
import { VaultScene } from "./pixels";

export const useSeason = () => useApi<any>("/season", 15_000);
/** Ticks once a second, for countdowns. */
export function useNow() { const [n, set] = useState(Date.now()); useEffect(() => { const i = setInterval(() => set(Date.now()), 1000); return () => clearInterval(i); }, []); return n; }
const sol = (raw: string | number) => `${units(raw, 9)} SOL`;

/** This round so far, with what each place would win right now. */
export function RoundBoard({ s, me }: { s: any; me?: string }) {
  if (!s) return <p className="muted">Loading</p>;
  if (!s.board.length) return <p className="muted">Nobody has flown this round. First place is open.</p>;
  return <ol>{s.board.slice(0, 10).map((r: any, i: number) => (
    <li key={r.wallet} className={me === r.wallet ? "me" : ""}><i>{i + 1}</i><b title={r.wallet}>{r.name}</b><time>{r.held !== null && Number(r.held) < s.need * 1e9 ? "needs coins" : Number(s.pot) >= Number(s.leastPot) ? sol((Number(s.pot) * s.prizes[i]) / 100) : ago(r.at)}</time><strong>{r.score}</strong></li>))}</ol>;
}

export function Season() {
  const { data: s } = useSeason(), now = useNow(), { account } = useWallet();
  const thin = s && Number(s.pot) < Number(s.leastPot);
  return (
    <section className="season">
      <div className="seasontop">
        <div className="pot">
          <h1>Season {s?.number ?? ""}</h1>
          <p className="potsum">{s ? units(s.pot, 9) : "–"}<small>SOL in the pot</small></p>
          <p className="potnext">{!s ? " " : !s.paying ? "Payouts are paused. The pot keeps filling." : <>This round ends in <b>{left(s.end - now)}</b>{thin && ". It needs 0.05 SOL to pay out, otherwise it carries over"}</>}</p>
          <div className="row"><Link to="/play" className="btn big">Fly for the pot</Link><Link to="/launch" className="btn ghost big">Feed it with a coin</Link></div>
        </div>
        <div className="scores frame"><h2>This round</h2><RoundBoard s={s} me={account?.address} /></div>
      </div>
      <ol className="path">
        <li><b>Coins fill it</b><span>Any coin paired with SOL can send part of its tax here instead of paying cashback. It all lands in one pot.</span></li>
        <li><b>Holders fly</b><span>Hold at least {s?.need ?? 0.1} SOL worth of those coins, connect that wallet and set a score. Only your best run in a round counts.</span></li>
        <li><b>The top 10 split it</b><span>Every {s?.hours ?? 3} hours the pot is sent straight to the winners' wallets: {(s?.prizes ?? []).join(", ")} percent. You can't win more than your coins are worth, and anything left carries over.</span></li>
      </ol>
      <div className="seasoncols">
        <div><h2>Paid rounds</h2>
          {!s?.rounds.length ? <p className="muted">No round has paid out yet.</p> : <ul className="paid">{s.rounds.map((r: any) => (
            <li key={r.round}><b>{sol(r.winners.reduce((n: number, w: any) => n + Number(w.amount), 0))}</b><span>{r.winners.length} {r.winners.length === 1 ? "pilot" : "pilots"}, best score {r.winners[0]?.score}</span><a href={`https://solscan.io/tx/${r.sig}`} target="_blank" rel="noreferrer">{r.status === "sending" ? "Sending" : ago(r.ends)}</a></li>))}</ul>}</div>
        <div><h2>Top earners this season</h2>
          {!s?.earners.length ? <p className="muted">Nobody yet. The season ends {s ? new Date(s.seasonEnds).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) : "soon"}.</p> : <ul className="paid">{s.earners.map((e: any) => <li key={e.wallet}><b>{sol(e.won)}</b><span className="mono">{short(e.wallet)}</span><span>best {e.best}</span></li>)}</ul>}</div>
      </div>
      <div className="feeders"><h2>Coins feeding the pot</h2>
        {!s?.coins.length ? <div className="feedempty frame"><VaultScene id="season" /><p>No coin feeds the pot yet. Pick the Season vault when you launch and yours will be the first.</p></div>
          : <p>{s.coins.slice(0, 40).map((c: any) => <Link key={c.mint} to={`/coin/${c.mint}`}><img src={c.image} alt="" />${c.symbol}</Link>)}</p>}
      </div>
      <p className="fine">The pot sits in a wallet run by Flappy's server{s?.wallet && <>, <a href={`https://solscan.io/account/${s.wallet}`} target="_blank" rel="noreferrer">which you can watch</a></>}. The server replays every run to check its score, but it can't tell a very good bot from a very good player.</p>
    </section>
  );
}
