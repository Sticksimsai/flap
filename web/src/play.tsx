import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { api, ago } from "./lib";
import { MARK, SHADE, type Put } from "./pixels";
import { FLOOR, PIG_X, TALL, TICKS, coinX, gateWidth, initials, newGame, step, type Game } from "../../shared/game";

const mem = { get: (k: string) => { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const FOUR = ["#..#.###.#..#", "#..#.#.#.#..#", "####.#.#.####", "...#.#.#....#", "...#.###....#"];
type Bit = { x: number; y: number; vx: number; vy: number; s: number };
type Phase = "ready" | "play" | "over";
type Fx = { bits: Bit[]; wing: number; shake: number; idle: number; missing: boolean };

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
function draw(put: Put, cols: number, rows: number, g: Game, fx: Fx, phase: Phase, f: number) {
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
    if (!p.got) { const c = Math.round(coinX(p) + x0), w = [7, 5, 2, 5][Math.floor(f / 7) % 4]; put(c + (7 - w) / 2, p.coin, 4, w, 7); if (w > 2) put(c + (7 - w) / 2 + 1, p.coin + 1, 5, w - 2, 5); }
  });
  put(0, FLOOR, 4, cols, 1); put(0, FLOOR + 1, 1, cols, rows - FLOOR);
  for (let x = -((g.far - sx) % 12); x < cols; x += 12) { put(x, FLOOR + 3, 2, 6, 2); put(x + 6, FLOOR + 7, 2, 6, 2); }
  // On tall screens the ground runs deep, with stones getting rarer on the way down.
  for (let y = FLOOR + 14, k = 0; y < rows; y += 9, k++) for (let x = -((g.far - sx) % 48) - 48 + (k * 19) % 48; x < cols; x += 48) put(x, y, 2, k % 2 ? 3 : 6, 2);
  for (const b of fx.bits) put(b.x, b.y, b.s, 2, 2);
  pig(put, PIG_X + sx, Math.round(phase === "ready" ? 58 + (f % 40 < 20 ? 0 : 1) : Math.min(g.y, FLOOR - 13)), phase === "ready" ? f % 24 - 12 : fx.wing, phase === "over");
}

function Board({ data, mine }: { data: any; mine: { name: string; score: number } | null }) {
  const [when, setWhen] = useState<"today" | "all">("today"), rows: any[] = data?.[when] ?? [];
  return (
    <div className="scores">
      <h2>High scores</h2>
      <div className="tabs wide" role="group" aria-label="Period"><button type="button" aria-pressed={when === "today"} onClick={() => setWhen("today")}>Today</button><button type="button" aria-pressed={when === "all"} onClick={() => setWhen("all")}>All time</button></div>
      {rows.length ? <ol>{rows.map((r, i) => <li key={r.name} className={mine?.name === r.name ? "me" : ""}><i>{i + 1}</i><b>{r.name}</b><time>{ago(r.at)}</time><strong>{r.score}</strong></li>)}</ol>
        : <p className="muted">{!data ? "Loading scores" : data.off ? "Scores can't be loaded right now. You can still play." : when === "today" ? "Nobody has scored in the last 24 hours. Easy first place." : "No scores yet. Easy first place."}</p>}
    </div>
  );
}

export function Play({ missing = false }: { missing?: boolean }) {
  const page = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), g = useRef<Game>(newGame(1)), fx = useRef<Fx>({ bits: [], wing: 0, shake: 0, idle: 0, missing });
  const run = useRef<{ id: string; seed: number } | null>(null), used = useRef<{ id: string; seed: number } | null>(null);
  const flaps = useRef<number[]>([]), lastFlap = useRef(0), press = useRef(false), now = useRef<Phase>("ready"), endAt = useRef(0), open = useRef(false);
  const [phase, setPhase] = useState<Phase>("ready"), [score, setScore] = useState(0), [best, setBest] = useState(() => Number(mem.get("pig-best")) || 0);
  const [name, setName] = useState(() => mem.get("pig-name")), [board, setBoard] = useState<any>(null), [saved, setSaved] = useState<any>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  fx.current.missing = missing;
  const go = (p: Phase) => { now.current = p; setPhase(p); };
  const fetchRun = useCallback(() => { run.current = null; void api("/game/start", {}).then((r) => { run.current = r; }, () => {}); }, []);
  useEffect(() => { fetchRun(); void api("/game/scores").then(setBoard, () => setBoard({ off: true })); }, [fetchRun]);

  const begin = useCallback(() => {
    // Without a run from the server you can still play, but there is nothing to save against.
    used.current = run.current;
    g.current = newGame(run.current?.seed ?? 1 + Math.floor(Math.random() * 2e9));
    flaps.current = []; lastFlap.current = 0; press.current = true; fx.current.bits = [];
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
    let raf = 0, last = 0, owed = 0, f = 0, rows = TALL;
    // The course is a fixed height. Narrow screens still get to see far enough ahead, and any spare height becomes ground.
    const size = () => {
      const w = page.current!.clientWidth, h = page.current!.clientHeight, d = devicePixelRatio || 1;
      const cell = Math.max(1, Math.floor(Math.min(h / TALL, w / 110) * d)) / d;
      c.width = Math.ceil(w / cell); c.height = rows = Math.ceil(h / cell);
      c.style.width = `${c.width * cell}px`; c.style.height = `${rows * cell}px`;
      page.current!.style.setProperty("--cell", `${cell}px`);
    };
    const put: Put = (x, y, s, w = 1, h = 1) => { ctx.fillStyle = SHADE[s]; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const watch = new ResizeObserver(size); watch.observe(page.current!); size();
    const burst = (x: number, y: number, n: number) => { for (let i = 0; i < n; i++) fx.current.bits.push({ x, y, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2.6, s: i % 3 ? 4 : 5 }); };
    const tick = () => {
      const G = g.current, X = fx.current;
      if (now.current === "play") {
        const flap = press.current, was = G.score, coins = G.coins; press.current = false;
        step(G, flap);
        if (flap) { flaps.current.push(G.t - lastFlap.current); lastFlap.current = G.t; X.wing = 9; }
        if (G.score !== was) setScore(G.score);
        if (G.coins !== coins) burst(PIG_X + 14, G.y + 7, 8);
        if (G.dead) {
          burst(PIG_X + 9, G.y + 7, 26); X.shake = still ? 0 : 16; endAt.current = performance.now();
          open.current = Boolean(used.current) && G.score > 0;
          setBest((b) => { const n = Math.max(b, G.score); mem.set("pig-best", String(n)); return n; });
          go("over");
        }
      }
      if (X.wing > 0) X.wing--; if (X.shake > 0) X.shake--;
      for (const b of X.bits) { b.x += b.vx; b.y += b.vy; b.vy += 0.12; }
      X.bits = X.bits.filter((b) => b.y < TALL);
      f++;
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      // A long gap means the tab was hidden, so the game waits instead of catching up.
      owed += Math.min(100, t - (last || t)); last = t;
      const each = 1000 / TICKS; let did = false;
      while (owed >= each) { owed -= each; tick(); did = true; }
      if (!did) return;
      ctx.clearRect(0, 0, c.width, c.height);
      draw(put, c.width, rows, g.current, fx.current, now.current, still && now.current === "ready" ? 0 : f);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); };
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = initials(name);
    if (!n) return setError("Use three letters or numbers. If you did, try different ones.");
    setBusy(true); setError("");
    try { const r = await api("/game/score", { id: used.current!.id, name: n, flaps: flaps.current }); setSaved(r); setBoard(r); mem.set("pig-name", n); open.current = false; }
    catch (err: any) { setError(err.message); if (/expired|add up/.test(err.message)) used.current = null; }
    finally { setBusy(false); }
  };
  const canSave = phase === "over" && score > 0 && used.current && !saved;
  const share = `https://x.com/intent/post?text=${encodeURIComponent(`I got ${score} flying a pig through candles on Flappy. Beat it.`)}&url=${encodeURIComponent("https://flappy.tools/play")}`;
  const tops: any[] = board?.all ?? [], touch = matchMedia("(pointer: coarse)").matches;
  const onPress = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("a,button,.crash")) return;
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
        <p>{tops.length ? tops.slice(0, 5).map((r, n) => <span key={r.name}>{n + 1}. {r.name} <b>{r.score}</b></span>) : board && !board.off ? "No scores yet. Easy first place." : " "}</p>
      </div>}
      {phase === "over" && <div className="crash frame"><div className="crashin">
        <div className="result" role="status">
          <h2>{saved ? `Number ${saved.rank} of all time` : score > 0 && score >= best ? "Your best yet" : "Crashed"}</h2>
          <p className="ends"><span><b>{score}</b>Score</span><span><b>{best}</b>Your best</span></p>
          {canSave ? <form onSubmit={save}><label>Your initials<input value={name} maxLength={3} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="PIG" onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} /></label><button className="btn" disabled={busy || name.length !== 3}>{busy ? "Saving" : "Save score"}</button></form>
            : score > 0 && !saved && !error && <p className="fine">Scores can't be saved right now.</p>}
          {error && <p className="err" role="alert">{error}</p>}
          <div className="row"><button type="button" className={`btn ${canSave ? "ghost" : ""}`} onClick={begin}>Play again</button>{score > 0 && <a className="btn ghost" href={share} target="_blank" rel="noreferrer">Post on X</a>}</div>
        </div>
        <Board data={board} mine={saved} />
      </div></div>}
    </main>
  );
}
