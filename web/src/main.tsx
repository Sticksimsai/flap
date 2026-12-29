import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/martian-mono/400.css";
import "@fontsource/martian-mono/600.css";
import "@fontsource/jersey-10/latin.css";
import "./style.css";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, MemoryRouter, Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { connect, disconnect, useWallet } from "./wallet";
import { short, useApi } from "./lib";
import { Logo } from "./pixels";
import { Ticker } from "./card";
import { useBeat } from "./live";
import { Home } from "./home";
import { Launch } from "./launch";
import { Coin } from "./coin";
import { Docs, Templates } from "./docs";
import { Footer } from "./footer";
import { Play } from "./play";
import { Season } from "./season";
import { Setup } from "./setup";

let openWallets: () => void = () => {};
export const askWallet = () => openWallets();

function WalletButton() {
  const { account } = useWallet();
  return <><button className="btn ghost" onClick={() => askWallet()}>{account ? short(account.address) : "Connect wallet"}</button><WalletDialog /></>;
}
export function WalletDialog() {
  const { wallets, account, wallet } = useWallet();
  const dlg = useRef<HTMLDialogElement>(null), [error, setError] = useState("");
  openWallets = () => { setError(""); dlg.current?.showModal(); };
  return (
      <dialog ref={dlg} onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
        <div className="dlg frame">
          <h2>{account ? wallet.name : "Connect a wallet"}</h2>
          {account ? <>
            <p className="mono break">{account.address}</p>
            <button className="btn" onClick={() => { void disconnect(); dlg.current?.close(); }}>Disconnect</button>
          </> : wallets.length ? wallets.map((w) => (
            <button key={w.name} className="wallet" onClick={() => connect(w).then(() => dlg.current?.close(), () => setError(`${w.name} didn't connect. Unlock it and try again.`))}>
              <img src={w.icon} alt="" width="28" height="28" />{w.name}
            </button>
          )) : <p>No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, then reload. On a phone, open this site inside your wallet app.</p>}
          {error && <p className="err" role="alert">{error}</p>}
          <button className="btn ghost" onClick={() => dlg.current?.close()}>Close</button>
        </div>
      </dialog>
  );
}

function Shell() {
  const { data: status } = useApi("/status"), at = useLocation(), beat = useBeat(), small = innerWidth <= 640;
  useEffect(() => { if (!at.hash) scrollTo(0, 0); }, [at.pathname]);
  // The game takes over the whole page, so it gets none of the site around it.
  if (!/^\/(launch|vaults|season|setup|docs|coin\/[^/]+)?\/?$/.test(at.pathname)) return <Play missing={!/^\/play\/?$/.test(at.pathname)} />;
  return (
    <>
      <header>
        <Link to="/" className="brand" aria-label="Flappy home"><Logo beat={beat} size={small ? 2 : 4} /></Link>
        <nav><NavLink to="/" end>Coins</NavLink><NavLink to="/season">Season</NavLink><NavLink to="/vaults">Vaults</NavLink><NavLink to="/docs">Docs</NavLink></nav>
        <Link to="/launch" className="btn">Launch a coin</Link><WalletButton />
      </header>
      {status && !status.ready && <p className="notice">{status.sample ? "Preview only. The coins shown are samples, and launching and trading switch on once the server is connected to Solana." : <>Launches aren't open yet. <Link to="/setup">See what's left</Link></>}</p>}
      <Ticker />
      <main>
        <Routes>
          <Route path="/" element={<Home />} /><Route path="/launch" element={<Launch status={status} />} />
          <Route path="/coin/:mint" element={<Coin status={status} />} /><Route path="/vaults" element={<Templates />} />
          <Route path="/season" element={<Season />} /><Route path="/setup" element={<Setup />} /><Route path="/docs" element={<Docs status={status} />} />
        </Routes>
      </main>
      <Footer status={status} beat={beat} />
    </>
  );
}
const Router = import.meta.env.VITE_PREVIEW ? MemoryRouter : BrowserRouter;
createRoot(document.getElementById("root")!).render(<Router><Shell /></Router>);
