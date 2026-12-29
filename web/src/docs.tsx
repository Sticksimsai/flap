import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { TEMPLATES } from "../../shared/routes";
import { pct } from "./lib";
import { ForkScene, VaultScene } from "./pixels";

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
export function Docs({ status }: { status: any }) {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.querySelector(hash)?.scrollIntoView(); }, [hash]);
  return (
    <section className="prose">
      <h1>How Flappy works</h1>
      <p>Pump.fun charges a creator fee on every trade. Normally one wallet keeps it. On Flappy the coin's creator splits it between up to five uses, and we call that fee the coin's tax.</p>
      <p>The tax and vault design is forked from <a href="https://flap.sh" target="_blank" rel="noreferrer">Flap</a>. <a href="#fork">See what came from where.</a></p>
      <h2>Launching</h2>
      <p>Your coin is a normal Pump.fun coin. It trades on Pump.fun's curve, moves to PumpSwap when it graduates, and shows up in other apps like any other. Your wallet signs the launch, and you are the creator on record.</p>
      <p>At launch, the split is written into Pump.fun's own fee sharing settings. Pump.fun allows that to be set once, so the split can't be changed afterwards by you or by us.</p>
      <h2>Tax rates</h2>
      <p>On SOL and USDC pairs, Pump.fun sets the rate and lowers it as market cap grows. On other pairs you choose the rate{status?.tax?.max ? `, up to ${pct(status.tax.max)}` : ""}. Buys and sells are charged the same.</p>
      {(status?.platformBps > 0 || status?.platformSolBps > 0) && <><h2 id="fee">Flappy's fee</h2>
      <p>{status.platformBps > 0 && `On pairs where you choose the tax, Flappy takes ${pct(status.platformBps)} of every trade. `}{status.platformSolBps > 0 ? `On SOL and USDC pairs, Flappy takes ${pct(status.platformSolBps)} of the tax.` : "On SOL and USDC pairs, Flappy takes nothing."} It comes out of the coin's tax, so traders don't pay extra, and your split applies to what is left. It is locked at launch like the rest.</p></>}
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
      <h2>Coin addresses</h2>
      <p>Coins launched here get an address ending in <b className="mono">fLappy</b>, in some mix of capitals. Solana addresses can't contain a lowercase L, so that letter is always a capital. The endings are found ahead of time, and if none are ready your coin gets an ordinary address.</p>
      <p>An ending is not proof that a coin was launched here, because anyone can search for one. Check that the coin has a page on this site.</p>
      <h2 id="fork">Forked from Flap</h2>
      <p>Flap is a launchpad for tax tokens on BNB Chain and other EVM chains. Its idea is that a coin's tax should do a job, and that anyone can add a new job as a vault. Flappy brings that idea to Solana.</p>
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
      <h2>Risk</h2>
      <p>Most new coins lose most of their value. A tax makes every buy and sell cost more, and burns or payouts don't make a coin worth holding on their own.</p>
    </section>
  );
}
