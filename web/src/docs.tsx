import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { TEMPLATES, lowestTax } from "../../shared/routes";
import { CUTS, pct, type Cut } from "./lib";
import { ForkScene, RouteScene, VaultScene } from "./pixels";
import { Slip, flip, type Shares } from "./slip";

export function Templates() {
  return (
    <section className="prose wideprose">
      <h1>Vaults</h1>
      <p>A vault is a rule for spending part of a coin's tax. Pick one when you launch and set its numbers.</p>
      <div className="vaults">{TEMPLATES.map((t) => (
        <article key={t.id} className="vcard frame"><VaultScene id={t.id} /><h2>{t.name}</h2><p>{t.summary}</p><p>{t.detail}</p>
          <dl>{t.fields.map((f) => <div key={f.name}><dt>{f.label}</dt><dd>{f.type === "address" ? "Wallet" : f.type === "time" ? "Date" : f.type === "percent" ? "Percent" : f.type === "duration" ? "Minutes" : f.type === "tokens" ? "Coins" : "Pair token"}</dd></div>)}</dl></article>))}</div>
      <Link to="/launch" className="btn big">Launch with a vault</Link>
    </section>
  );
}
const FORK = [
  ["Tax", "taxRate, charged by the coin's own contract", "Pump.fun's creator fee. One rate for buys and sells", "Adapted"],
  ["Split", "mktBps, deflationBps, dividendBps, lpBps", "Creator, burn, holders and liquidity shares in Pump.fun's fee config", "Kept"],
  ["Lock", "Set in the contract at launch", "Pump.fun lets the split be set once", "Kept"],
  ["Vault forms", "vaultDataSchema() lists a vault's settings", "Templates list their settings the same way", "Kept"],
  ["Example vault", "FreeCoin", "Giveaway, which also asks claimers to hold the coin", "Ported"],
  ["Payout token", "Any token the creator picks", "The token the coin is paired with", "Changed"],
  ["Who holds vault money", "A smart contract", "Wallets run by Flappy's server", "Weaker"],
  ["Adding vaults", "Anyone can publish one", "Added by us in the repo for now", "Not yet"],
];
const MENU: [string, [string, string][]][] = [
  ["Basics", [["how", "How it works"], ["numbers", "Try the numbers"], ["launching", "Launching"]]],
  ["The tax", [["fee", "Rates and fees"], ["routes", "The five routes"], ["vaults", "Vaults"], ["season", "The season pot"], ["timing", "When it pays"]]],
  ["Trust", [["trust", "Who holds the money"], ["draw", "Check a draw"], ["address", "Coin addresses"], ["risk", "Risk"]]],
  ["Origins", [["fork", "Forked from Flap"]]],
];
const IDS = MENU.flatMap(([, items]) => items.map(([id]) => id));
/** The menu beside the page. It marks whichever section is being read. */
function Menu() {
  const [now, setNow] = useState("how");
  useEffect(() => {
    let raf = 0;
    const look = () => {
      raf = 0;
      const end = innerHeight + scrollY >= (document.querySelector(".doc")?.getBoundingClientRect().bottom ?? 0) + scrollY;
      const seen = IDS.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? 1e9) < 190);
      setNow(end ? IDS[IDS.length - 1] : seen[seen.length - 1] ?? IDS[0]);
    };
    const on = () => { raf ||= requestAnimationFrame(look); };
    look(); addEventListener("scroll", on, { passive: true }); addEventListener("resize", on);
    return () => { removeEventListener("scroll", on); removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  return (
    <details className="menu" open={innerWidth > 1020}>
      <summary>On this page</summary>
      <nav aria-label="On this page">{MENU.map(([group, items]) => <div key={group}><b>{group}</b>{items.map(([id, name]) => <Link key={id} to={`#${id}`} aria-current={now === id ? "location" : undefined}>{name}</Link>)}</div>)}</nav>
    </details>
  );
}

const cash = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const GETS: Record<Cut, string> = { wallet: "to the creator", burn: "buys coins and burns them", holders: "shared between holders", liquidity: "saved for the pool", vault: "into the vault" };
/** Follows one trade through the tax, with the same sums the server uses. */
function Numbers({ status }: { status: any }) {
  const fee = status?.platformBps ?? 0, max = status?.tax?.max ?? 100, min = Math.min(max, Math.max(10, lowestTax({ tradeBps: fee, setRateShareBps: 0 })));
  const [size, setSize] = useState(1000), [picked, setTax] = useState(100), tax = Math.max(min, Math.min(max, picked));
  const [shares, setShares] = useState<Shares>({ wallet: 2000, burn: 3000, holders: 3000, liquidity: 2000, vault: 0 });
  const all = (size * tax) / 10_000, ours = (size * fee) / 10_000, rest = all - ours;
  return (
    <div className="sum frame">
      <div className="sumtop">
        <div><span className="lab">Someone trades</span><div className="tabs" role="group" aria-label="Trade size">{[100, 1000, 10_000].map((n) => <button key={n} type="button" aria-pressed={size === n} onClick={() => setSize(n)}>${n.toLocaleString("en-US")}</button>)}</div></div>
        {min < max ? <label>Tax rate, {pct(tax)}<input type="range" min={min} max={max} step={5} value={tax} onChange={(e) => setTax(Number(e.target.value))} /></label> : <p><span className="lab">Tax rate, {pct(max)}</span><span className="muted">The most Pump.fun allows</span></p>}
      </div>
      <Slip shares={shares} onChange={setShares} />
      <div className="picks" role="group" aria-label="Routes">{CUTS.map((c) => <button type="button" key={c.key} className="pick" aria-pressed={shares[c.key] > 0} onClick={() => setShares(flip(shares, c.key))}><i className={`sw r-${c.key}`} />{c.name}</button>)}</div>
      <dl className="tally" aria-live="polite">
        <div className="big"><dt>Tax on this trade</dt><dd>{cash(all)}</dd></div>
        {CUTS.filter((c) => shares[c.key] > 0).map((c) => <div key={c.key}><dt><i className={`sw r-${c.key}`} />{c.name}<small>{GETS[c.key]}</small></dt><dd>{cash((rest * shares[c.key]) / 10_000)}</dd></div>)}
        {fee > 0 && <div><dt><i className="sw r-none" />Flappy<small>{pct(fee)} of the trade</small></dt><dd>{cash(ours)}</dd></div>}
      </dl>
      <p className="fine">For pairs other than SOL and USDC. Pump.fun's own fees are charged on top.</p>
    </div>
  );
}

const ROUTES: [Cut, string, string][] = [
  ["wallet", "Pump.fun pays the wallet you name.", "Goes straight from Pump.fun. Flappy never holds it."],
  ["burn", "Buys the coin, then burns what it bought.", "Each buy is kept to 1% of the pool or less, so it doesn't shove the price around."],
  ["holders", "Pays everyone who holds enough of the coin.", "Bigger holders get more. You're paid in the pair token. On token pairs, a wallet is paid once it has an account for that token."],
  ["liquidity", "Makes the coin's trading pool deeper for good.", "Waits until the coin graduates, because Pump.fun's curve takes no outside liquidity. Then it's added to the PumpSwap pool and the pool shares are burned."],
  ["vault", "Follows a rule you pick from the templates.", "Feed the season pot, split it, give it away, raffle it or lock it until a date."],
];
export function Docs({ status }: { status: any }) {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!hash) return;
    // The page above can still be loading, so hold the place until it settles or the reader moves.
    const go = () => document.getElementById(hash.slice(1))?.scrollIntoView(), grow = new ResizeObserver(go), stop = () => grow.disconnect();
    go(); grow.observe(document.body);
    const t = setTimeout(stop, 2500), on = ["wheel", "touchstart", "keydown", "pointerdown"];
    on.forEach((e) => addEventListener(e, stop, { passive: true }));
    return () => { stop(); clearTimeout(t); on.forEach((e) => removeEventListener(e, stop)); };
  }, [hash, key]);
  const fee = status?.platformBps ?? 0, solFee = status?.platformSolBps ?? 0, max = status?.tax?.max ?? 100;
  const low = Math.max(10, lowestTax({ tradeBps: fee, setRateShareBps: 0 }));
  return (
    <div className="docs">
      <Menu />
      <article className="prose doc">
        <section id="how">
          <h1>How Flappy works</h1>
          <p>Every trade on Pump.fun pays a small creator fee, and normally one wallet keeps it. On Flappy, the fee gets a job. It can burn the coin, pay holders, deepen the pool or fill a vault. We call it the coin's tax.</p>
          <p>The creator picks the split at launch. Pump.fun then locks it, so neither the creator nor Flappy can change it later.</p>
        </section>
        <section id="numbers">
          <h2>Try the numbers</h2>
          <p>Change the trade and the split to see where the money ends up.</p>
          <Numbers status={status} />
        </section>
        <section id="launching">
          <h2>Launching</h2>
          <ol className="path">
            <li><b>Pick a pair</b><span>It's the token people buy your coin with. The tax is collected and paid out in it.</span></li>
            <li><b>Split the tax</b><span>Use one route or all five. Check it twice, because it can only be set once.</span></li>
            <li><b>Sign</b><span>Your wallet creates the coin and locks the split. You are the creator on record.</span></li>
          </ol>
          <p>The result is a normal Pump.fun coin. It trades on Pump.fun's curve, moves to PumpSwap when it graduates and shows up in other apps like any other.</p>
          <p>If your wallet has to sign the lock separately and that step fails, the coin still exists but its tax goes to you alone. The coin's page shows a warning and a button to finish.</p>
          <Link to="/launch" className="btn">Launch a coin</Link>
        </section>
        <section id="fee">
          <h2>Rates and fees</h2>
          <p>Buys and sells are taxed the same. The rate depends on the pair.</p>
          <table className="versus">
            <thead><tr><th>Pair</th><th>Tax rate</th><th>Flappy's fee</th></tr></thead>
            <tbody>
              <tr><th scope="row">SOL or USDC</th><td data-l="Tax rate">Set by Pump.fun. It changes with market cap.</td><td data-l="Flappy's fee">{solFee > 0 ? `${pct(solFee)} of the tax` : "None"}</td></tr>
              <tr><th scope="row">Anything else</th><td data-l="Tax rate">{low >= max ? `${pct(max)}, the most Pump.fun allows` : `Set by the creator, from ${pct(low)} to ${pct(max)}`}</td><td data-l="Flappy's fee">{fee > 0 ? `${pct(fee)} of every trade` : "None"}</td></tr>
            </tbody>
          </table>
          {(fee > 0 || solFee > 0) && <p>Our fee comes out of the tax, so traders don't pay extra for it. The creator's split applies to what is left. It's locked at launch like everything else.</p>}
        </section>
        <section id="routes">
          <h2>The five routes</h2>
          <ul className="ways">{ROUTES.map(([k, what, how]) => <li key={k} className="frame"><RouteScene k={k} /><div><h3>{CUTS.find((c) => c.key === k)!.name}</h3><p>{what}</p><p>{how}</p></div></li>)}</ul>
        </section>
        <section id="vaults">
          <h2>Vaults</h2>
          <p>A vault is a rule for one part of the tax. You pick a template and fill in its numbers.</p>
          <dl className="long">{TEMPLATES.map((t) => <div key={t.id}><dt>{t.name}</dt><dd>{t.summary}</dd></div>)}</dl>
          <p><Link to="/vaults">See every template and its settings</Link></p>
        </section>
        <section id="season">
          <h2>The season pot</h2>
          <p>Coins with the Season vault all pay into one pot. When a round ends, the 10 best scores in <Link to="/play">Fly the pig</Link> split it, and the SOL goes straight to their wallets.</p>
          <p>Wallets must hold coins that feed the pot, both to be paid and to set the limit: nobody wins more than their coins are worth. Holdings are checked after the round ends. Unused prizes carry over, and so does the whole pot if it's under 0.05 SOL.</p>
          <p>The server replays each run before it counts, so scores can't be made up. It can't spot a bot that really plays well. Flappy can block wallets that abuse it, and at most two wallets on one connection can be paid.</p>
          <p><Link to="/season">See the pot and this round</Link></p>
        </section>
        <section id="timing">
          <h2>When it pays</h2>
          <p>Flappy checks each coin about once a minute. It acts when there is enough to be worth the network fee, which is around 0.01 SOL on SOL pairs. Smaller amounts wait and add up.</p>
          <p>On SOL pairs, network fees come out of the vault. On token pairs, Flappy covers them.</p>
        </section>
        <section id="trust">
          <h2>Who holds the money</h2>
          <p>Pump.fun enforces the split. What happens to each share after that depends on where it goes. Pump.fun says it may still make limited changes itself if a community takes over a coin.</p>
          <table className="versus">
            <thead><tr><th>Share</th><th>Held by</th><th>What you rely on</th></tr></thead>
            <tbody>
              <tr><th scope="row">Creator, Split vault</th><td data-l="Held by">Nobody. Pump.fun pays the wallets directly.</td><td data-l="You rely on">Pump.fun</td></tr>
              <tr><th scope="row">Burn, holders, liquidity, other vaults</th><td data-l="Held by">A wallet made for that coin and route, or the shared season pot</td><td data-l="You rely on">Flappy's server, which has the keys</td></tr>
              <tr><th scope="row">Your own wallet</th><td data-l="Held by">You. Flappy never sees your keys.</td><td data-l="You rely on">Yourself</td></tr>
            </tbody>
          </table>
          <p className="callout"><b>No smart contract forces the second row.</b> You are trusting Flappy to follow the rules shown on the coin's page. Every step leaves a receipt there that links to its transaction, so you can check that it did.</p>
        </section>
        <section id="draw">
          <h2>Check a draw</h2>
          <p>Before each draw, Flappy saves the list of entrants and names a Solana block that doesn't exist yet. That block's hash picks the winner. You can repeat the sum yourself.</p>
          <ol className="path">
            <li><b>Get the list</b><span>Open <code>/api/coins/COIN/draws</code> on this site, with the coin's address in place of COIN. It shows each draw's block number, called the slot, and every entrant's balance. Look up that block's hash on a Solana explorer.</span></li>
            <li><b>Hash the block</b><span>Take SHA-256 of <code>blockhash:COIN</code>. Read the result as one big hexadecimal number, divide it by the total of all balances and keep the remainder.</span></li>
            <li><b>Walk the list</b><span>Sort entrants by address: digits, then capitals, then lowercase. Go down the list, subtracting each balance from the remainder. The first wallet whose balance is bigger than what's left won.</span></li>
          </ol>
          <p>If Solana skipped the named block, the next one that exists is used. The receipt says which.</p>
        </section>
        <section id="address">
          <h2>Coin addresses</h2>
          <p>Coins launched here get an address ending in <b className="mono">fLappy</b>, in some mix of capitals. Solana addresses can't contain a lowercase L, so that letter is always a capital. If none are ready, your coin gets an ordinary address.</p>
          <p className="callout"><b>The ending isn't proof.</b> Anyone can search for an address like it. To be sure a coin was launched here, check that it has a page on this site.</p>
        </section>
        <section id="risk">
          <h2>Risk</h2>
          <p>Most new coins lose most of their value. A tax makes every buy and sell cost more, and burns or payouts don't make a coin worth holding on their own.</p>
        </section>
        <section id="fork">
          <h2>Forked from Flap</h2>
          <p><a href="https://flap.sh" target="_blank" rel="noreferrer">Flap</a> is a launchpad for tax tokens on BNB Chain and other EVM chains. Its idea is that a coin's tax should do a job, and that anyone can add a new job as a vault. Flappy brings that idea to Solana.</p>
      <ForkScene />
      <p>It is a fork of the design, not a copy of the contracts. Flap runs on Solidity, which Solana can't run, and its public code covers the vault interfaces and one example vault. We worked from those files, which are marked MIT and credited to the Flap Team, and wrote everything here for Solana.</p>
      <div className="scroll"><table className="versus">
        <thead><tr><th>Part</th><th>Flap</th><th>Flappy</th></tr></thead>
        <tbody>{FORK.map(([a, b, c, k]) => <tr key={a}><th scope="row">{a}<small>{k}</small></th><td data-l="Flap">{b}</td><td data-l="Flappy">{c}</td></tr>)}</tbody>
      </table></div>
      <h3>The same vault, before and after</h3>
      <p>In Flap, each vault describes its own settings, and the site draws the form from that description. Flappy works the same way. This is Flap's example vault and our port of it.</p>
      <div className="codes">
        <figure><figcaption>Flap, FreeCoin.sol</figcaption><pre>{`schema.fields = new FieldDescriptor[](2);
schema.fields[0] = FieldDescriptor(
  "maxReward", "uint256",
  "Maximum BNB reward per claim", 18);
schema.fields[1] = FieldDescriptor(
  "cooldown", "uint256",
  "Cooldown period between claims
   in seconds", 0);`}</pre></figure>
        <figure><figcaption>Flappy, routes.ts</figcaption><pre>{`fields: [
  { name: "maxReward", type: "amount",
    label: "Most per claim" },
  { name: "cooldown", type: "duration",
    label: "Wait between claims" },
  // new: stops people farming it
  { name: "minHold", type: "tokens",
    label: "Must hold" },
]`}</pre></figure>
      </div>
      <p>Read the originals in <a href="https://github.com/nzenov/FlapVaultExample" target="_blank" rel="noreferrer">Flap's vault example</a> and <a href="https://docs.flap.sh/flap/" target="_blank" rel="noreferrer">Flap's docs</a>. Our code is in <a href="https://github.com/Sticksimsai/flap" target="_blank" rel="noreferrer">the Flappy repo</a>. Flap did not make, review or endorse this site.</p>
        </section>
      </article>
    </div>
  );
}
