import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { TEMPLATES } from "../../shared/routes";
import { pct } from "./lib";
import { VaultScene } from "./pixels";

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
export function Docs({ status }: { status: any }) {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.querySelector(hash)?.scrollIntoView(); }, [hash]);
  return (
    <section className="prose">
      <h1>How Flappy works</h1>
      <p>Pump.fun charges a creator fee on every trade. Normally one wallet keeps it. On Flappy the coin's creator splits it between up to five uses, and we call that fee the coin's tax.</p>
      <h2>Launching</h2>
      <p>Your coin is a normal Pump.fun coin. It trades on Pump.fun's curve, moves to PumpSwap when it graduates, and shows up in other apps like any other. Your wallet signs the launch, and you are the creator on record.</p>
      <p>At launch, the split is written into Pump.fun's own fee sharing settings. Pump.fun allows that to be set once, so the split can't be changed afterwards by you or by us.</p>
      <h2>Tax rates</h2>
      <p>On SOL and USDC pairs, Pump.fun sets the rate and lowers it as market cap grows. On other pairs you choose the rate{status?.tax?.max ? `, up to ${pct(status.tax.max)}` : ""}. Buys and sells are charged the same.</p>
      <h2>The five routes</h2>
      <dl className="long">
        <div><dt>Creator</dt><dd>Pump.fun pays the wallet you name.</dd></div>
        <div><dt>Burn</dt><dd>Flappy buys the coin with this share and burns what it bought. Buys are kept under 1% of the pool each time.</dd></div>
        <div><dt>Holders</dt><dd>Split by how much each wallet holds, and paid in the pair token. If the coin is paired with a tokenized stock, holders are paid in that stock.</dd></div>
        <div><dt>Liquidity</dt><dd>Held until the coin graduates, because the curve can't take outside liquidity. After that it is added to the PumpSwap pool and the pool shares are burned.</dd></div>
        <div><dt>Vault</dt><dd>Follows a template. See <Link to="/vaults">Vaults</Link>.</dd></div>
      </dl>
      <h2 id="trust">What you are trusting</h2>
      <p>The split is enforced by Pump.fun. What happens next depends on the route.</p>
      <p>Creator shares and Split vaults go straight from Pump.fun to the wallets listed. Flappy never holds them.</p>
      <p>Burn, holder, liquidity and other vault shares go to a wallet made for that coin and that route. Flappy's server holds the keys to those wallets and does the work. No smart contract forces it to, so you are relying on Flappy to follow the rules shown on the coin's page. Every step has a receipt that links to its transaction.</p>
      <h2>Timing</h2>
      <p>Flappy checks each coin about once a minute and acts when there is enough to be worth the network fee. On SOL pairs that is around 0.01 SOL. Fees come out of the vault, and token pairs are covered by Flappy.</p>
      <h2>Checking a draw</h2>
      <p>Before each draw, Flappy saves the list of entrants and names a Solana block that doesn't exist yet. When it does, its hash picks the winner. The <a href="https://solscan.io" target="_blank" rel="noreferrer">block</a> and the list are both public, so you can run the same sum and get the same wallet.</p>
      <h2>Risk</h2>
      <p>Most new coins lose most of their value. A tax makes every buy and sell cost more, and burns or payouts don't make a coin worth holding on their own.</p>
    </section>
  );
}
