import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { api, ago, left, short, units } from "./lib";
import { WalletDialog, askWallet } from "./main";
import { RoundBoard, useNow, useSeason } from "./season";
import { seasonSignIn, seasonToken, useWallet } from "./wallet";
import { MARK, SHADE, type Put } from "./pixels";
import { COIN, FLOOR, PIG_X, TALL, TICKS, coinX, gateWidth, initials, newGame, step, type Game } from "../../shared/game";

const mem = { get: (k: string) => { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const FOUR = ["#..#.###.#..#", "#..#.#.#.#..#", "####.#.#.####", "...#.#.#....#", "...#.###....#"];
type Bit = { x: number; y: number; vx: number; vy: number; s: number };
type Phase = "ready" | "play" | "over";
type Face = { mint: string; symbol: string; image: string; pic: HTMLCanvasElement };
type Fx = { faces: Face[]; pops: { x: number; y: number; t: number; text: string }[]; bits: Bit[]; wing: number; shake: number; idle: number; missing: boolean };

/** A gate is a stack of candles joined by wicks. */
function candles(put: Put, x: number, from: number, to: number, seed: number, up: boolean) {
  const w = gateWidth, tall = to - from;
  put(x + w / 2 - 1, from, 3, 2, tall);
  let y = up ? to : from, i = 0;
  while (up ? y > from : y < to) {
    const h = Math.min(up ? y - from : to - y, 15 + ((seed * 7 + i * 11) % 14)), top = up ? y - h : y, full = (seed + i) % 3 !== 0;
    put(x, top, 4, w, h); put(x + 1, top + 1, full ? 3 : 1, w - 2, Math.max(0, h - 2));
    if (full) put(x + 2, top + 2, 4, 2, Math.max(0, h - 4));
    y += up ? -(h + 5) : h + 5; i++;
  }
  // The end you have to miss is always solid and bright.
  put(x, up ? to - 2 : from, 5, w, 2);
}
function pig(put: Put, x: number, y: number, wing: number, dead: boolean) {
  MARK.forEach((row, j) => [...row].forEach((k, i) => { if (k !== "." && k !== "#") put(x + i, dead ? y + 14 - j : y + j, Number(k)); }));
  const w = wing > 0 ? 1 : 0;
  for (const s of [0, 1]) for (let i = 0; i < 6; i++) { const wx = s ? x + 17 + i : x - i, wy = y + 7 + (w ? i * 0.7 : -i * 0.9); put(wx, wy, i % 2 ? 5 : 4, 1, 4 - (i >> 1)); }
}
/** Goes round the launched coins in order, and starts again when it runs out. */
const faceOf = (fx: Fx, i: number): Face | undefined => fx.faces.length ? fx.faces[i % fx.faces.length] : undefined;
/** A spinning coin with a launched coin's picture on it. Before anything has launched it is a plain one. */
function token(ctx: CanvasRenderingContext2D, put: Put, x: number, y: number, face: Face | undefined, f: number) {
  const r = COIN / 2, turn = Math.max(0.12, Math.sqrt(Math.abs(Math.cos(f * 0.04))));
  if (!face) { const w = Math.max(2, Math.round(COIN * turn)); put(x + (COIN - w) / 2, y + 1, 4, w, COIN - 2); if (w > 4) { put(x + (COIN - w) / 2 + 1, y, 4, w - 2, COIN); put(x + (COIN - w) / 2 + 2, y + 2, 5, w - 4, COIN - 4); } return; }
  ctx.save(); ctx.translate(x + r, y + r); ctx.scale(turn, 1);
  ctx.fillStyle = SHADE[4]; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(0, 0, r - 0.9, 0, 7); ctx.clip();
  const d = COIN - 1.6; ctx.drawImage(face.pic, -d / 2, -d / 2, d, d);
  ctx.restore();
}
function draw(ctx: CanvasRenderingContext2D, put: Put, cols: number, rows: number, g: Game, fx: Fx, phase: Phase, f: number) {
  const sx = fx.shake > 0 ? (f % 4 < 2 ? 1 : -1) : 0, x0 = -g.far + sx;
  for (let i = 0; i < 40; i++) { const x = (((i * 53 - g.far * 0.12) % (cols + 20)) + cols + 20) % (cols + 20); put(x, (i * 37) % 100, i % 5 ? 1 : 2, 1, 1); }
  // A far-off chart drifts past behind everything.
  for (let i = -1; i < cols / 9 + 2; i++) { const n = i + Math.floor((g.far * 0.3) / 9), h = 16 + ((n * 7919) % 23 + 23) % 23; const x = i * 9 - ((g.far * 0.3) % 9); put(x, FLOOR - h, 1, 5, h); put(x + 2, FLOOR - h - 5, 1, 1, 5); }
  if (phase === "ready" && fx.missing) {
    const z = Math.min(8, Math.floor((cols - 16) / 13)), left = Math.floor((cols - z * 13) / 2), top = 18;
    FOUR.forEach((row, j) => [...row].forEach((c, i) => { if (c === "#") { put(left + i * z, top + j * z, (i + j + Math.floor(f / 10)) % 9 === 0 ? 4 : 2, z - 1, z - 1); } }));
  }
  g.gates.forEach((p, i) => {
    const x = Math.round(p.x + x0);
    if (x > cols || x < -80) return;
    candles(put, x, 0, p.top, i + g.seed % 97, true); candles(put, x, p.top + p.gap, FLOOR, i * 3 + g.seed % 89, false);
    if (!p.got) token(ctx, put, Math.round(coinX(p) + x0), p.coin, faceOf(fx, i), f + i * 9);
  });
  put(0, FLOOR, 4, cols, 1); put(0, FLOOR + 1, 1, cols, rows - FLOOR);
  for (let x = -((g.far - sx) % 12); x < cols; x += 12) { put(x, FLOOR + 3, 2, 6, 2); put(x + 6, FLOOR + 7, 2, 6, 2); }
  // On tall screens the ground runs deep, with stones getting rarer on the way down.
  for (let y = FLOOR + 14, k = 0; y < rows; y += 9, k++) for (let x = -((g.far - sx) % 48) - 48 + (k * 19) % 48; x < cols; x += 48) put(x, y, 2, k % 2 ? 3 : 6, 2);
  for (const b of fx.bits) put(b.x, b.y, b.s, 2, 2);
  ctx.textAlign = "center"; ctx.font = '10px "Jersey 10"';
  for (const p of fx.pops) { ctx.fillStyle = SHADE[p.t > 34 ? 4 : 5]; ctx.fillText(p.text, p.x, p.y - p.t * 0.35); }
  pig(put, PIG_X + sx, Math.round(phase === "ready" ? 58 + (f % 40 < 20 ? 0 : 1) : Math.min(g.y, FLOOR - 13)), phase === "ready" ? f % 24 - 12 : fx.wing, phase === "over");
}

function Board({ data, mine, season, me }: { data: any; mine: { name: string; score: number } | null; season: any; me?: string }) {
  const [when, setWhen] = useState<"pot" | "today" | "all">("pot"), rows: any[] = data?.[when] ?? [];
  return (
    <div className="scores">
      <h2>High scores</h2>
      <div className="tabs wide" role="group" aria-label="Period"><button type="button" aria-pressed={when === "pot"} onClick={() => setWhen("pot")}>Pot</button><button type="button" aria-pressed={when === "today"} onClick={() => setWhen("today")}>Today</button><button type="button" aria-pressed={when === "all"} onClick={() => setWhen("all")}>All time</button></div>
      {when === "pot" ? <RoundBoard s={season} me={me} /> : rows.length ? <ol>{rows.map((r, i) => <li key={r.name} className={mine?.name === r.name ? "me" : ""}><i>{i + 1}</i><b>{r.name}</b><time>{ago(r.at)}</time><strong>{r.score}</strong></li>)}</ol>
        : <p className="muted">{!data ? "Loading scores" : data.off ? "Scores can't be loaded right now. You can still play." : when === "today" ? "Nobody has scored in the last 24 hours. Easy first place." : "No scores yet. Easy first place."}</p>}
    </div>
  );
}

export function Play({ missing = false }: { missing?: boolean }) {
  const page = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), g = useRef<Game>(newGame(1)), fx = useRef<Fx>({ faces: [], pops: [], bits: [], wing: 0, shake: 0, idle: 0, missing });
  const run = useRef<{ id: string; seed: number } | null>(null), used = useRef<{ id: string; seed: number } | null>(null);
  const flaps = useRef<number[]>([]), lastFlap = useRef(0), press = useRef(false), now = useRef<Phase>("ready"), endAt = useRef(0), open = useRef(false);
  const [phase, setPhase] = useState<Phase>("ready"), [score, setScore] = useState(0), [best, setBest] = useState(() => Number(mem.get("pig-best")) || 0);
  const [caught, setCaught] = useState<Face[]>([]), haul = useRef<Face[]>([]);
  const [name, setName] = useState(() => mem.get("pig-name")), [board, setBoard] = useState<any>(null), [saved, setSaved] = useState<any>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const { account } = useWallet(), { data: season, reload: reloadSeason } = useSeason(), clock = useNow(), [signed, setSigned] = useState(0), token = signed >= 0 ? seasonToken() : null;
  fx.current.missing = missing;
  const go = (p: Phase) => { now.current = p; setPhase(p); };
  const fetchRun = useCallback(() => { run.current = null; void api("/game/start", {}).then((r) => { run.current = r; }, () => {}); }, []);
  useEffect(() => { fetchRun(); void api("/game/scores").then(setBoard, () => setBoard({ off: true })); }, [fetchRun]);

  // The coins in the air are real ones from the launchpad. A picture joins once it has loaded, and a broken one never does.
  useEffect(() => {
    void api("/coins?sort=mcap").then((list: any[]) => list.filter((c) => c.image).slice(0, 40).forEach((c) => {
      const pic = new Image(); pic.onload = () => {
        // Cropped square and shrunk once, so a huge picture doesn't slow the game down.
        const face = document.createElement("canvas"), w = pic.naturalWidth || 1, h = pic.naturalHeight || 1, k = 160 / Math.min(w, h);
        face.width = face.height = 160;
        face.getContext("2d")!.drawImage(pic, (160 - w * k) / 2, (160 - h * k) / 2, w * k, h * k);
        fx.current.faces.push({ mint: c.mint, symbol: c.symbol, image: c.image, pic: face });
      }; pic.src = c.image;
    }), () => {});
  }, []);

  const begin = useCallback(() => {
    // Without a run from the server you can still play, but there is nothing to save against.
    used.current = run.current;
    g.current = newGame(run.current?.seed ?? 1 + Math.floor(Math.random() * 2e9));
    flaps.current = []; lastFlap.current = 0; press.current = true; fx.current.bits = []; fx.current.pops = []; haul.current = []; setCaught([]);
    setScore(0); setSaved(null); setError(""); open.current = false; go("play"); fetchRun();
  }, [fetchRun]);
  const tap = useCallback(() => {
    if (now.current === "play") press.current = true;
    else if (now.current === "ready") begin();
    // After a crash, wait a beat, and never throw away a score that can still be saved.
    else if (!open.current && performance.now() - endAt.current > 600) begin();
  }, [begin]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!["Space", "ArrowUp", "KeyW"].includes(e.code) || e.metaKey || e.ctrlKey || e.altKey) return;
      const at = e.target as HTMLElement;
      if (now.current !== "play" && at.closest?.("input,textarea,button,a,summary,dialog")) return;
      e.preventDefault(); if (!e.repeat) tap();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [tap]);

  useEffect(() => {
    const c = canvas.current!, ctx = c.getContext("2d")!, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, last = 0, owed = 0, f = 0, rows = TALL, cols = 0;
    // The course is a fixed height. Narrow screens still get to see far enough ahead, and any spare height becomes ground.
    const size = () => {
      const w = page.current!.clientWidth, h = page.current!.clientHeight, d = devicePixelRatio || 1;
      const cell = Math.max(1, Math.floor(Math.min(h / TALL, w / 110) * d)) / d, k = Math.round(cell * d);
      cols = Math.ceil(w / cell); rows = Math.ceil(h / cell);
      // Drawn at full resolution, so the coin pictures stay sharp while everything else lands on whole blocks.
      c.width = cols * k; c.height = rows * k; ctx.setTransform(k, 0, 0, k, 0, 0); ctx.imageSmoothingQuality = "high";
      c.style.width = `${cols * cell}px`; c.style.height = `${rows * cell}px`;
      page.current!.style.setProperty("--cell", `${cell}px`);
    };
    const put: Put = (x, y, s, w = 1, h = 1) => { ctx.fillStyle = SHADE[s]; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const watch = new ResizeObserver(size); watch.observe(page.current!); size();
    const burst = (x: number, y: number, n: number) => { for (let i = 0; i < n; i++) fx.current.bits.push({ x, y, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2.6, s: i % 3 ? 4 : 5 }); };
    const tick = () => {
      const G = g.current, X = fx.current;
      if (now.current === "play") {
        const next = G.gates.map((p) => p.got), flap = press.current, was = G.score, coins = G.coins; press.current = false;
        step(G, flap);
        if (flap) { flaps.current.push(G.t - lastFlap.current); lastFlap.current = G.t; X.wing = 9; }
        if (G.score !== was) setScore(G.score);
        if (G.coins !== coins) {
          burst(PIG_X + 14, G.y + 7, 8);
          const i = G.gates.findIndex((p, n) => p.got && !next[n]), face = faceOf(X, i);
          if (face) haul.current.push(face);
          X.pops.push({ x: PIG_X + 14, y: G.y - 2, t: 0, text: face ? `$${face.symbol.slice(0, 10)}` : "+1" });
        }
        if (G.dead) {
          burst(PIG_X + 9, G.y + 7, 26); X.shake = still ? 0 : 16; endAt.current = performance.now();
          open.current = Boolean(used.current) && G.score > 0;
          setBest((b) => { const n = Math.max(b, G.score); mem.set("pig-best", String(n)); return n; });
          setCaught([...new Map(haul.current.map((c) => [c.mint, c])).values()]);
          go("over");
        }
      }
      if (X.wing > 0) X.wing--; if (X.shake > 0) X.shake--;
      for (const b of X.bits) { b.x += b.vx; b.y += b.vy; b.vy += 0.12; }
      X.bits = X.bits.filter((b) => b.y < TALL);
      for (const p of X.pops) p.t++;
      X.pops = X.pops.filter((p) => p.t < 48);
      f++;
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      // A long gap means the tab was hidden, so the game waits instead of catching up.
      owed += Math.min(100, t - (last || t)); last = t;
      const each = 1000 / TICKS; let did = false;
      while (owed >= each) { owed -= each; tick(); did = true; }
      if (!did) return;
      ctx.clearRect(0, 0, cols, rows);
      draw(ctx, put, cols, rows, g.current, fx.current, now.current, still && now.current === "ready" ? 0 : f);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); };
  }, []);

  /** Ties this browser's scores to a wallet, so they count for the pot. */
  const joinPot = async () => {
    if (!account) return askWallet();
    setError("");
    try { await seasonSignIn(season.host, (b) => api("/season/signin", b)); setSigned((n) => n + 1); }
    catch (err: any) { setError(/reject|denied|cancel/i.test(err.message) ? "You cancelled in your wallet. You can still save without the pot." : err.message); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = initials(name);
    if (!n) return setError("Use three letters or numbers. If you did, try different ones.");
    setBusy(true); setError("");
    try { const r = await api("/game/score", { id: used.current!.id, name: n, flaps: flaps.current, token: seasonToken() ?? undefined }); setSaved(r); setBoard(r); reloadSeason(); mem.set("pig-name", n); open.current = false; }
    catch (err: any) { setError(err.message); if (/expired|add up/.test(err.message)) used.current = null; }
    finally { setBusy(false); }
  };
  const canSave = phase === "over" && score > 0 && used.current && !saved;
  const share = `https://x.com/intent/post?text=${encodeURIComponent(`I got ${score} flying a pig through candles on Flappy. Beat it.`)}&url=${encodeURIComponent("https://flappy.tools/play")}`;
  const tops: any[] = board?.all ?? [], touch = matchMedia("(pointer: coarse)").matches;
  const onPress = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("a,button,.crash,dialog")) return;
    e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.(); tap();
  };
  return (
    <main className="game" ref={page} onPointerDown={onPress}>
      <canvas ref={canvas} className="pixels" role="img" aria-label="A pig flying between candlesticks" />
      <div className="hud">
        {phase !== "play" && <Link to="/">See all coins</Link>}
        <p>{tops[0] && <span>Top {tops[0].name} {tops[0].score}</span>}<span>Best {best}</span><b>{score}</b></p>
      </div>
      {phase === "ready" && <div className="cue">
        <h1>{missing ? "This page flew away" : "Fly the pig"}</h1>
        <button type="button" onClick={begin}>{touch ? "Tap anywhere to fly the pig" : "Press space to fly the pig"}</button>
        {season && Number(season.pot) > 0 && <p className="prize"><span><b>{units(season.pot, 9)} SOL</b> pot, split by the top 10 in {left(season.end - clock)}</span> <Link to="/season">How to win it</Link></p>}
        <p>{tops.length ? tops.slice(0, 5).map((r, n) => <span key={r.name}>{n + 1}. {r.name} <b>{r.score}</b></span>) : board && !board.off ? "No scores yet. Easy first place." : " "}</p>
      </div>}
      {phase === "over" && <div className="crash frame"><div className="crashin">
        <div className="result" role="status">
          <h2>{saved?.pot ? `Number ${saved.pot.place} this round` : saved ? `Number ${saved.rank} of all time` : score > 0 && score >= best ? "Your best yet" : "Crashed"}</h2>
          <p className="ends"><span><b>{score}</b>Score</span><span><b>{best}</b>Your best</span></p>
          {canSave && season && (token ? <p className="inpot">Counts for the pot as <span className="mono">{short(account.address)}</span></p> : <button type="button" className="btn ghost" onClick={joinPot}>{account ? "Sign in to play for the pot" : "Connect a wallet to play for the pot"}</button>)}
          {saved?.pot && <p className="inpot">{saved.pot.holds ? "You hold enough to be paid if you stay in the top 10. Keep your coins until the round ends." : `To be paid, hold ${saved.pot.need} SOL worth of the coins feeding the pot when the round ends.`} <Link to="/season">See them</Link></p>}
          {canSave ? <form onSubmit={save}><label>Your initials<input value={name} maxLength={3} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="PIG" onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></label><button className="btn" disabled={busy || name.length !== 3}>{busy ? "Saving" : "Save score"}</button></form>
            : score > 0 && !saved && !error && <p className="fine">Scores can't be saved right now.</p>}
          {caught.length > 0 && <div className="caught"><h3>Coins you caught</h3><p>{caught.slice(0, 12).map((c) => <Link key={c.mint} to={`/coin/${c.mint}`} title={c.symbol}><img src={c.image} alt="" /><span>${c.symbol}</span></Link>)}</p></div>}
          {error && <p className="err" role="alert">{error}</p>}
          <div className="row"><button type="button" className={`btn ${canSave ? "ghost" : ""}`} onClick={begin}>Play again</button>{score > 0 && <a className="btn ghost" href={share} target="_blank" rel="noreferrer">Post on X</a>}</div>
        </div>
        <Board data={board} mine={saved} season={season} me={account?.address} />
      </div></div>}
      <WalletDialog />
    </main>
  );
}
