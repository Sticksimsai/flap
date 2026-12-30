import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { CUTS, api, pct, useApi } from "./lib";
import { Slip, flip, type Shares } from "./slip";
import { Card } from "./card";
import { VaultScene } from "./pixels";
import { signAll, useWallet } from "./wallet";
import { askWallet } from "./main";
import { TEMPLATES, checkAllocation, isAddress, lowestTax, platformShare, templateById, type Allocation, type Field, type Params } from "../../shared/routes";

const blank = (id: string): Params => Object.fromEntries(templateById(id)!.fields.map((f) => [f.name, f.initial ?? ""]));
const localTime = (s: string) => { if (!s) return ""; const d = new Date(Number(s) * 1000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
/** Draws any template from its field list, so new templates need no form code. */
function VaultFields({ fields, row, set, unit }: { fields: Field[]; row: Params; set: (p: Params) => void; unit: string }) {
  return <div className="grid2">{fields.map((f) => (
    <label key={f.name}>{f.label}<small>{f.type === "amount" ? unit : f.help}</small>
      {f.type === "time"
        ? <input type="datetime-local" value={localTime(row[f.name])} onChange={(e) => set({ ...row, [f.name]: e.target.value ? String(Math.floor(new Date(e.target.value).getTime() / 1000)) : "" })} />
        : <input className={f.type === "address" ? "mono" : ""} inputMode={f.type === "address" ? undefined : "decimal"} spellCheck={false} value={row[f.name] ?? ""} onChange={(e) => set({ ...row, [f.name]: e.target.value.trim() })} />}
    </label>))}</div>;
}

type Step = { label: string; state: "wait" | "now" | "done" | "failed" };
export function Launch({ status }: { status: any }) {
  const { account } = useWallet(), { data: pairs } = useApi<any[]>("/pairs");
  const [f, setF] = useState({ name: "", symbol: "", description: "", x: "", telegram: "", website: "", buy: "" });
  const [image, setImage] = useState(""), [pair, setPair] = useState<any>(null), [custom, setCustom] = useState(""), [tax, setTax] = useState("1");
  // A split set on the home page comes along, as long as it still adds up.
  const sent = (useLocation().state as any)?.shares as Shares | undefined;
  const [shares, setShares] = useState<Shares>(() => sent && CUTS.every((c) => Number.isInteger(sent[c.key]) && sent[c.key] >= 0) && CUTS.reduce((n, c) => n + sent[c.key], 0) === 10_000
    ? sent : { wallet: 2000, burn: 4000, holders: 4000, liquidity: 0, vault: 0 });
  const [wallet, setWallet] = useState(""), [minHold, setMinHold] = useState("100000"), [tpl, setTpl] = useState("season"), [rows, setRows] = useState<Params[]>([blank("season")]);
  const [error, setError] = useState(""), [steps, setSteps] = useState<Step[] | null>(null), [mint, setMint] = useState("");
  const p = pair ?? pairs?.[0], busy = steps?.some((s) => s.state === "now") ?? false;
  const max = (status?.tax?.max ?? 100) / 100, fee = { tradeBps: status?.platformBps ?? 0, setRateShareBps: status?.platformSolBps ?? 0 };
  const min = Math.min(max, Math.max(0.1, lowestTax(fee) / 100)), fixed = min >= max, taxBps = p?.kind === "custom" ? Math.round(Number(tax) * 100) : null;
  useEffect(() => { if (status) setTax((t) => String(Math.max(min, Math.min(max, Number(t) || max)))); }, [status, min, max]);
  const ours = taxBps == null ? fee.setRateShareBps : taxBps >= min * 100 ? platformShare(taxBps, fee) : 0;
  const alloc: Allocation = useMemo(() => ({
    wallet: wallet || account?.address || "", walletBps: shares.wallet, burnBps: shares.burn, holdersBps: shares.holders, liquidityBps: shares.liquidity, vaultBps: shares.vault,
    minHold: Number(minHold), vault: shares.vault ? { template: tpl, rows } : null,
  }), [wallet, account, shares, minHold, tpl, rows]);
  const upd = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  const pick = (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return setError("Use a PNG, JPG, GIF or WebP picture.");
    if (file.size > 4_000_000) return setError("That picture is over 4 MB. Use a smaller one.");
    const r = new FileReader(); r.onload = () => { setImage(String(r.result)); setError(""); }; r.readAsDataURL(file);
  };
  const find = async () => { try { setPair(await api(`/pairs/${custom.trim()}`)); setError(""); } catch (e: any) { setError(e.message); } };

  const send = async (built: any) => {
    const list: Step[] = built.steps.map((s: any) => ({ label: s.label, state: "wait" }));
    const show = (i: number, state: Step["state"]) => { list[i] = { ...list[i], state }; setSteps([...list]); };
    setMint(built.mint); setSteps([...list]);
    const signed = await signAll(built.steps.map((s: any) => s.tx));
    for (let i = 0; i < signed.length; i++) {
      show(i, "now");
      try { await api("/launch/submit", { id: built.id, index: i, tx: signed[i], lastValidBlockHeight: built.lastValidBlockHeight }); show(i, "done"); }
      catch (e) { show(i, "failed"); throw e; }
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError("");
    if (!account) return askWallet();
    if (!image) return setError("Add a picture for the coin.");
    const bad = checkAllocation(alloc);
    if (bad) return setError(bad);
    try {
      await send(await api("/launch/prepare", {
        wallet: account.address, name: f.name, symbol: f.symbol, description: f.description, image, links: { x: f.x, telegram: f.telegram, website: f.website },
        pair: p.mint, taxPercent: p.kind === "custom" ? Number(tax) : null, allocation: alloc, buy: f.buy || "0",
      }));
    } catch (err: any) { setError(/reject|denied|cancel/i.test(err.message) ? "You cancelled in your wallet. Nothing was sent." : err.message); setSteps((s) => (s?.some((x) => x.state === "done" || x.state === "failed") ? s : null)); }
  };
  const landed = steps?.[0]?.state === "done", allDone = steps?.every((s) => s.state === "done");
  const t = templateById(tpl)!;

  return (
    <form className="launch" onSubmit={submit}>
      <div className="sheets">
        <h1>Launch a coin</h1>
        <fieldset className="frame" disabled={busy || landed}>
          <legend>The coin</legend>
          <div className="ident">
            <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
              {image ? <img src={image} alt="Your coin's picture" /> : <span>Add picture<small>Up to 4 MB</small></span>}
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            <div className="grid2">
              <label>Name<input required maxLength={32} value={f.name} onChange={upd("name")} /></label>
              <label>Ticker<input required maxLength={13} value={f.symbol} onChange={upd("symbol")} /></label>
              <label className="wide">Description<textarea rows={2} maxLength={1000} value={f.description} onChange={upd("description")} /></label>
            </div>
          </div>
          <details><summary>Add links</summary><div className="grid2">
            <label>X<input type="url" placeholder="https://x.com/…" value={f.x} onChange={upd("x")} /></label>
            <label>Telegram<input type="url" placeholder="https://t.me/…" value={f.telegram} onChange={upd("telegram")} /></label>
            <label>Website<input type="url" placeholder="https://" value={f.website} onChange={upd("website")} /></label>
          </div></details>
        </fieldset>

        <fieldset className="frame" disabled={busy || landed}>
          <legend>Pair and tax rate</legend>
          <p>People buy the coin with this token, and the tax is collected and paid out in it.</p>
          <div className="chips">{pairs?.slice(0, 24).map((x) => <button type="button" key={x.mint} aria-pressed={p?.mint === x.mint} onClick={() => setPair(x)} title={x.name}>{x.image && <img src={x.image} alt="" width="20" height="20" />}{x.symbol}</button>)}
            {pair && !pairs?.some((x) => x.mint === pair.mint) && <button type="button" aria-pressed>{pair.symbol}</button>}</div>
          <div className="row"><label className="grow">Or pair with any Pump.fun coin<input className="mono" placeholder="Coin address" value={custom} onChange={(e) => setCustom(e.target.value)} /></label><button type="button" className="btn ghost" disabled={!isAddress(custom.trim())} onClick={find}>Use this</button></div>
          {p && (p.kind === "custom"
            ? fixed ? <p className="hint">The tax on {p.symbol} pairs is {max}% of every buy and sell. That is the most Pump.fun allows.{fee.tradeBps > 0 && ` Flappy's ${pct(fee.tradeBps)} comes out of it.`}</p> : <label className="rate">Tax rate<small>Charged on every buy and sell, from {min}% to {max}%.{fee.tradeBps > 0 && ` Flappy's ${pct(fee.tradeBps)} comes out of it.`}</small><span className="row"><input type="range" min={min} max={max} step="0.1" value={tax} onChange={(e) => setTax(e.target.value)} aria-label="Tax rate" /><input className="tight" inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} aria-label="Tax rate in percent" />%</span></label>
            : <p className="hint">Pump.fun sets the creator fee on {p.symbol} pairs, and it changes with market cap. To choose your own rate, pick a pair other than SOL or USDC.</p>)}
        </fieldset>

        <fieldset className="frame" disabled={busy || landed}>
          <legend>Where the tax goes</legend>
          <p>Drag the handles to change the split. Pump.fun lets it be set once, so check it before you launch.</p>
          <Slip shares={shares} onChange={setShares} />
          <div className="picks">{CUTS.map((c) => <button type="button" key={c.key} className="pick" aria-pressed={shares[c.key] > 0} onClick={() => setShares(flip(shares, c.key))}><i className={`sw r-${c.key}`} />{c.name}</button>)}</div>
          <dl className="does">{CUTS.filter((c) => shares[c.key] > 0).map((c) => <div key={c.key}><dt><i className={`sw r-${c.key}`} />{c.name}</dt><dd>{c.does}</dd></div>)}</dl>
          {shares.wallet > 0 && <label>Creator wallet<input className="mono" spellCheck={false} placeholder={account ? account.address : "Your connected wallet"} value={wallet} onChange={(e) => setWallet(e.target.value.trim())} /></label>}
          {shares.holders > 0 && <label>Coins needed to be paid<small>Wallets holding fewer are skipped.</small><input inputMode="numeric" value={minHold} onChange={(e) => setMinHold(e.target.value.replace(/\D/g, ""))} /></label>}
          {shares.vault > 0 && <div className="vaultbox frame">
            <h3>Vault template</h3>
            <div className="chips">{TEMPLATES.map((x) => <button type="button" key={x.id} aria-pressed={tpl === x.id} onClick={() => { setTpl(x.id); setRows([blank(x.id)]); }}>{x.name}</button>)}</div>
            <div className="vtop"><VaultScene id={tpl} key={tpl} /><p>{t.detail}{tpl === "season" && <> <Link to="/season">See the pot</Link></>}{tpl === "season" && p && p.kind !== "sol" && <b className="err"> Pick SOL as the pair to use it.</b>}</p></div>
            {rows.map((r, i) => <div className="vrow" key={i}><VaultFields fields={t.fields} row={r} unit={`In ${p?.symbol ?? "the pair token"}`} set={(v) => setRows(rows.map((o, j) => (j === i ? v : o)))} />{t.repeats && rows.length > 1 && <button type="button" className="link" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>}</div>)}
            {t.repeats && rows.length < 8 && <button type="button" className="btn ghost" onClick={() => setRows([...rows, blank(tpl)])}>Add a wallet</button>}
          </div>}
        </fieldset>

        <fieldset className="frame" disabled={busy || landed}>
          <legend>Your first buy</legend>
          <label>Amount in {p?.symbol ?? "SOL"}<small>Optional. It goes through right after the coin is created, so others can buy before you.</small><input inputMode="decimal" placeholder="0" value={f.buy} onChange={upd("buy")} /></label>
        </fieldset>
      </div>

      <aside className="total">
        <Card preview c={{ symbol: f.symbol.replace(/^\$/, "") || "TICKER", name: f.name || "Your coin", image, quote_symbol: p?.symbol ?? "SOL", alloc, spark: [], progress: 0 }} />
        <div className="receipt frame">
          <dl>
            <div><dt>Pair</dt><dd>{p?.symbol ?? "–"}</dd></div>
            <div><dt>Tax</dt><dd>{p?.kind === "custom" ? `${tax || 0}%` : "Pump.fun rate"}</dd></div>
            {CUTS.filter((c) => shares[c.key] > 0).map((c) => <div key={c.key}><dt>{c.key === "vault" ? `${t.name} vault` : c.name}</dt><dd>{pct(shares[c.key])}</dd></div>)}
            {status?.ready && <div><dt>Address</dt><dd>{status.vanity > 0 ? "ends fLappy" : "Ordinary"}</dd></div>}
            {ours > 0 && <div><dt>Flappy's fee</dt><dd>{taxBps == null ? `${pct(ours)} of the tax` : `${pct(fee.tradeBps)} of trades`}</dd></div>}
            {Number(f.buy) > 0 && <div><dt>First buy</dt><dd>{f.buy} {p?.symbol}</dd></div>}
          </dl>
          {status?.ready && !status.vanity && <p className="fine">No address ending in fLappy is ready right now. Launch with an ordinary one, or come back in a few minutes.</p>}
          {ours > 0 && <p className="fine">Flappy's fee comes out of the tax, so traders don't pay extra. Your split applies to the rest{taxBps == null ? "" : `, which is ${pct(taxBps - fee.tradeBps)} of each trade`}.</p>}
          {(shares.burn > 0 || shares.holders > 0 || shares.liquidity > 0 || (shares.vault > 0 && tpl !== "split")) && <p className="fine">Flappy's server runs these routes from wallets it controls. <Link to="/docs#trust">What that means</Link></p>}
          {steps && <ol className="steps">{steps.map((s) => <li key={s.label} className={s.state}>{s.label}<span>{{ wait: "Waiting", now: "Sending", done: "Done", failed: "Failed" }[s.state]}</span></li>)}</ol>}
          {error && <p className="err" role="alert">{error}</p>}
          {landed ? <>{!allDone && !busy && <p className="fine">Your coin exists. If its tax isn't locked yet, you can finish that on its page.</p>}<Link className="btn big" to={`/coin/${mint}`}>Open your coin</Link></>
            : <button className="btn big" disabled={busy || (status && !status.ready)}>{status && !status.ready ? "Launches aren't open yet" : busy ? "Launching" : account ? "Launch" : "Connect wallet"}</button>}
        </div>
      </aside>
    </form>
  );
}
