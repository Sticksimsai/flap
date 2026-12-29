import { useRef } from "react";
import { Link } from "react-router-dom";
import { BankScene } from "./pixels";

const out = { target: "_blank", rel: "noreferrer" };
export function Footer({ status, beat }: { status: any; beat: number }) {
  const flap = useRef(0);
  return (
    <footer>
      <div className="foot">
        <div className="fsay">
          <h2>Programmable tax coins on Pump.fun</h2>
          <Link to="/launch" className="btn">Launch a coin</Link>
          {status && <Link to="/setup" className={`fstate ${status.ready ? "on" : ""}`}><i />{status.sample ? "Preview with sample coins" : status.ready ? "Launches are open" : "Launches aren't open yet"}</Link>}
        </div>
        <nav aria-label="Site"><h3>Flappy</h3><Link to="/">Coins</Link><Link to="/launch">Launch</Link><Link to="/season">Season pot</Link><Link to="/vaults">Vaults</Link><Link to="/play">Fly the pig</Link><Link to="/setup">Status</Link></nav>
        <nav aria-label="Docs"><h3>Docs</h3><Link to="/docs">How it works</Link><Link to="/docs#fee">Rates and fees</Link><Link to="/docs#trust">Who holds the money</Link><Link to="/docs#draw">Check a draw</Link></nav>
        <nav aria-label="Source"><h3>Source</h3><Link to="/docs#fork">Forked from Flap</Link><a href="https://github.com/Sticksimsai/flap" {...out}>Our code</a><a href="https://github.com/nzenov/FlapVaultExample" {...out}>Flap's example vault</a><a href="https://flap.sh" {...out}>flap.sh</a></nav>
      </div>
      <p className="ffine">Built on Pump.fun from Flap's tax and vault design. Not run by or affiliated with Flap, Pump.fun or the Flappy Bird game. Most new coins lose most of their value.</p>
      <button type="button" className="bank" aria-label="Make the pig flap and drop coins" onClick={() => { flap.current++; }}><BankScene beat={beat} flaps={flap} /></button>
    </footer>
  );
}
