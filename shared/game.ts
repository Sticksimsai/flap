/**
 * The piggy game's rules. The browser plays it and the server replays it from the same seed and the same
 * flaps, so a score is only ever what the server worked out for itself. Keep to + - * / and whole-number
 * bit operations here: those give the same answer on every machine, which Math.sin and friends do not.
 */
export const TALL = 144, FLOOR = 134, PIG_X = 26, TICKS = 60, LONGEST = TICKS * 60 * 30;
const GATE_W = 16, APART = 80, FIRST = 190, BOX = { x: 4, y: 3, w: 11, h: 10 };
export type Gate = { x: number; top: number; gap: number; coin: number; got: boolean; done: boolean };
export type Game = { seed: number; n: number; t: number; far: number; y: number; vy: number; score: number; coins: number; dead: boolean; gates: Gate[]; last: number };

export const newGame = (seed: number): Game => ({ seed, n: seed | 0, t: 0, far: 0, y: 58, vy: 0, score: 0, coins: 0, dead: false, gates: [], last: 45 });
function random(g: Game) {
  g.n = (g.n + 0x6d2b79f5) | 0;
  let t = Math.imul(g.n ^ (g.n >>> 15), 1 | g.n);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** Gates come out in order, so the same seed always builds the same course. */
function build(g: Game) {
  const i = g.gates.length, gap = Math.max(38, 54 - i * 0.4), low = 10, high = FLOOR - 10 - gap;
  // No gate is further from the last one than a pig can climb or fall in time.
  const reach = 44, from = Math.max(low, g.last - reach), to = Math.min(high, g.last + reach);
  const top = Math.round(from + random(g) * (to - from));
  g.last = top;
  g.gates.push({ x: FIRST + i * APART, top, gap, coin: Math.round(18 + random(g) * (FLOOR - 44)), got: false, done: false });
}
export const speed = (score: number) => Math.min(1.75, 1.15 + score * 0.008);
export const gateWidth = GATE_W;
/** Coins hang halfway between one gate and the next. */
export const COIN = 11, coinX = (gate: Gate) => gate.x + GATE_W + (APART - GATE_W) / 2 - 5;

/** One sixtieth of a second. */
export function step(g: Game, flap: boolean) {
  if (g.dead) return;
  g.t++;
  while (FIRST + g.gates.length * APART < g.far + 420) build(g);
  if (flap) g.vy = -2.35;
  g.vy = Math.min(3, g.vy + 0.16);
  g.y += g.vy;
  if (g.y < -4) { g.y = -4; g.vy = 0; }
  g.far += speed(g.score);
  const l = g.far + PIG_X + BOX.x, r = l + BOX.w, u = g.y + BOX.y, d = u + BOX.h;
  if (d >= FLOOR) { g.dead = true; return; }
  for (let i = Math.max(0, Math.floor((g.far - FIRST) / APART) - 1); i < g.gates.length; i++) {
    const p = g.gates[i];
    if (p.x > r) break;
    if (l < p.x + GATE_W && (u < p.top || d > p.top + p.gap)) { g.dead = true; return; }
    if (!p.done && l > p.x + GATE_W) { p.done = true; g.score++; }
    const c = coinX(p);
    if (!p.got && l < c + COIN && r > c && u < p.coin + COIN && d > p.coin) { p.got = true; g.score++; g.coins++; }
  }
  if (g.t >= LONGEST) g.dead = true;
}
/** Plays a finished run again. `flaps` holds the gaps between flaps, in ticks. Null if it isn't a real run. */
export function replay(seed: number, flaps: unknown): Game | null {
  if (!Array.isArray(flaps) || !flaps.length || flaps.length > 12_000 || flaps.some((n) => !Number.isInteger(n) || n < 1 || n > LONGEST)) return null;
  const g = newGame(seed);
  let i = 0, next = flaps[0] as number;
  while (!g.dead) {
    const now = g.t + 1 === next;
    step(g, now);
    if (now) next += ++i < flaps.length ? (flaps[i] as number) : Infinity;
  }
  // Every flap has to have happened before the end.
  return i === flaps.length ? g : null;
}
const RUDE = new Set(["ASS", "CUM", "FAG", "FUK", "FUC", "FUX", "KKK", "NIG", "NGR", "KYS", "SEX", "TIT", "DIK", "COK", "CNT", "JIZ", "GAS", "NAZ", "HH8", "H88", "KIK", "SPC", "PAK", "GOK", "RAP", "PED"]);
export const initials = (s: unknown) => { const n = String(s ?? "").toUpperCase(); return /^[A-Z0-9]{3}$/.test(n) && !RUDE.has(n) ? n : null; };
