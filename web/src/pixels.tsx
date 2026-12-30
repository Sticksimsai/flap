import { useEffect, useRef } from "react";
import type { Cut } from "./lib";
import { PIG, PIG_MID } from "./pig";

/** Shades from black to white, all in one green. Scenes only ever paint with these. */
export const SHADE = ["#050805", "#0b2114", "#0d4a26", "#0fa34a", "#1dff7a", "#d9ffe6"];
export type Put = (x: number, y: number, shade: number, w?: number, h?: number) => void;
export type Frame = (put: Put, cols: number, rows: number, f: number) => void;

/** A low-resolution canvas stepped at 20 frames a second. Sleeps when it is off screen. */
export function Pixels({ scene, cell = 4, className = "", label }: { scene: Frame; cell?: number; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null), draw = useRef(scene);
  draw.current = scene;
  useEffect(() => {
    const c = ref.current!, g = c.getContext("2d")!, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let seen = false, last = 0, f = 0, raf = 0;
    const paint = () => {
      g.clearRect(0, 0, c.width, c.height);
      draw.current((x, y, s, w = 1, h = 1) => { g.fillStyle = SHADE[Math.max(0, Math.min(5, s | 0))]; g.fillRect(Math.round(x), Math.round(y), w, h); }, c.width, c.height, f++);
    };
    const size = new ResizeObserver(() => {
      const w = Math.floor(c.clientWidth / cell), h = Math.floor(c.clientHeight / cell);
      if (w < 1 || h < 1 || (w === c.width && h === c.height)) return;
      c.width = w; c.height = h;
      // Reduced motion gets one settled picture instead of a moving one.
      if (still) for (let i = 0; i < 160; i++) paint(); else paint();
    });
    const loop = (t: number) => { raf = 0; if (t - last >= 50) { last = t; paint(); } if (seen) raf = requestAnimationFrame(loop); };
    const watch = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen && !raf && !still) raf = requestAnimationFrame(loop); });
    size.observe(c); watch.observe(c);
    return () => { size.disconnect(); watch.disconnect(); cancelAnimationFrame(raf); seen = false; };
  }, [cell]);
  return <canvas ref={ref} className={`pixels ${className}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

/* ---------- logo ---------- */
/** The pig, small. # and digits are shades; dots are empty. */
export const MARK = ["...#..............", "...##....00000....", "...###44444444433.", "..444444444444433.", "..4555544444555443", "..4555544444505443", "..4550544444555444", "..4455444444444444", "#444442222222444##", "5444422022202444#5", ".444422222222444..", "..44444444444444..", "...444400044444...", "...##.445544.##...", "...##...55...##..."];
const WORD = ["#####.##.....###..####..####..##..##", "##....##....##.##.##.##.##.##.##..##", "####..##....#####.####..####...####.", "##....##....##.##.##....##......##..", "##....#####.##.##.##....##......##.."];
/** The flying pig, then the name in pixels. `beat` changes send a glint across the letters. */
export function Logo({ beat = 0, size = 4 }: { beat?: number; size?: number }) {
  const at = useRef(-99), seen = useRef(beat), now = useRef(0);
  if (seen.current !== beat) { seen.current = beat; at.current = now.current; }
  const scene: Frame = (put, _c, _r, f) => {
    now.current = f;
    if (f % 90 === 0) at.current = f;
    const p = (f - at.current) * 0.9;
    WORD.forEach((row, y) => [...row].forEach((k, x) => { if (k === "#") put(x, y, Math.abs(x - p) < 2 ? 4 : 5); }));
  };
  return (
    <span className="logo">
      <picture><source srcSet="/logo.png" media="(prefers-reduced-motion: reduce)" /><img src="/logo.gif" alt="" /></picture>
      <span style={{ width: WORD[0].length * size, height: 5 * size }}><Pixels scene={scene} cell={size} /></span>
    </span>
  );
}

/* ---------- one small simulation per route ---------- */
type Bin = { heat: number; level: number; wave: number; spin: number; lift: number; cells: number[]; fire: Uint8Array | null; fw: number };
const bin = (): Bin => ({ heat: 0, level: 0.3, wave: 0, spin: 0, lift: 0, cells: Array(60).fill(0), fire: null, fw: 0 });
const DITHER = [[0, 2], [3, 1]];

function hit(k: Cut, b: Bin) {
  if (k === "burn") b.heat = Math.min(1, b.heat + 0.3);
  if (k === "wallet") b.level += 0.05;
  if (k === "liquidity") { b.wave = Math.min(1.6, b.wave + 0.5); b.level += 0.025; }
  if (k === "vault") { b.spin += 1; b.level += 0.034; }
  if (k === "holders") for (let i = 0; i < 3; i++) b.cells[Math.floor(Math.random() * 25)] = 1;
}
function drawBin(k: Cut, b: Bin, put: Put, x0: number, y0: number, w: number, h: number, f: number, on: boolean) {
  for (let i = 0; i < w; i += on ? 1 : 3) { put(x0 + i, y0 + h - 1, on ? 3 : 1); }
  for (let j = 0; j < h; j += on ? 1 : 3) { put(x0, y0 + j, on ? 2 : 1); put(x0 + w - 1, y0 + j, on ? 2 : 1); }
  if (!on) return;
  const ix = x0 + 2, iw = w - 4, ih = h - 3, base = y0 + h - 2;
  if (k === "burn") {
    // The old demo-scene fire: heat rises from the bottom row, cooling and drifting as it goes.
    const fh = ih + 1;
    if (!b.fire || b.fw !== iw || b.fire.length !== iw * fh) { b.fire = new Uint8Array(iw * fh); b.fw = iw; }
    b.heat = Math.max(0.34, b.heat - 0.02);
    for (let x = 0; x < iw; x++) { const e = Math.abs((x + 0.5) / iw - 0.5) * 2; b.fire[(fh - 1) * iw + x] = Math.random() < 0.6 + b.heat * 0.4 ? (15 + b.heat * 20) * (1 - e * e * 0.72) : 5; }
    for (let y = 0; y < fh - 1; y++) for (let x = 0; x < iw; x++) {
      const v = b.fire[(y + 1) * iw + Math.max(0, Math.min(iw - 1, x + Math.floor(Math.random() * 3) - 1))];
      b.fire[y * iw + x] = Math.max(0, v - Math.floor(Math.random() * 2.35));
    }
    for (let y = 0; y < fh; y++) for (let x = 0; x < iw; x++) { const v = b.fire[y * iw + x]; if (v > 1) put(ix + x, base - fh + 1 + y, v > 24 ? 5 : v > 13 ? 4 : v > 7 ? 3 : v > 3 ? 2 : 1); }
  } else if (k === "wallet") {
    // Coins stack up, then the lot is lifted out.
    if (b.level >= 1) { b.lift += 1.8; if (b.lift > h) { b.lift = 0; b.level = 0.08; } }
    const n = Math.max(1, Math.floor((iw + 1) / 8)), cw = Math.floor((iw + 1) / n) - 1, tall = Math.floor((ih - 3) / 3), all = Math.min(1, b.level) * tall * n;
    for (let j = 0; j < n; j++) {
      // The middle stacks run a little ahead of the outside ones.
      const c = Math.min(tall, Math.max(0, Math.round(all / n + [1, 3, 0, 2, 1][j % 5] - 1.4)));
      for (let i = 0; i < c; i++) { const y = base - 1 - i * 3 - b.lift, x = ix + j * (cw + 1); if (y > y0) { put(x, y, 4, cw, 2); put(x, y, 5, cw - 2, 1); put(x + cw - 1, y + 1, 3); } }
    }
  } else if (k === "liquidity") {
    b.wave *= 0.965; if (b.level > 0.84) b.level = 0.84; b.level = Math.max(0.3, b.level - 0.0009);
    for (let x = 0; x < iw; x++) {
      const top = Math.round(base - ih * b.level + Math.sin(x * 0.42 + f * 0.22) * (0.8 + b.wave * 2) + Math.sin(x * 0.19 - f * 0.13) * 0.9);
      for (let y = Math.max(y0 + 1, top); y <= base; y++) { const d = y - top; put(ix + x, y, d === 0 ? 5 : d < 3 ? 4 : DITHER[y & 1][x & 1] < 4 - d / 5 ? 3 : 2); }
    }
    // Bubbles, and somebody who lives in there.
    const surf = base - ih * b.level;
    for (let q = 0; q < 4; q++) { const y = base - ((f * (0.35 + q * 0.09) + q * 11) % (ih * b.level)); if (y > surf + 4) put(ix + 2 + ((q * 7 + Math.round(Math.sin(f * 0.1 + q))) % Math.max(1, iw - 4)), y, 4, 1 + (q & 1), 1 + (q & 1)); }
    const run = Math.max(1, iw - 7), t = (f * 0.3) % (run * 2), right = t < run, x = ix + Math.round(right ? t : run * 2 - t), y = Math.round(base - ih * b.level * 0.42 + Math.sin(f * 0.09) * 1.5);
    if (y > surf + 4) { put(x + 1, y, 5, 5, 3); put(right ? x : x + 6, y - 1, 5, 1, 2); put(right ? x : x + 6, y + 2, 5, 1, 2); put(right ? x + 4 : x + 2, y + 1, 0); }
  } else if (k === "holders") {
    // A crowd. Whoever was just paid jumps, with the coin over their head.
    const sx = 6, sy = 10, nx = Math.max(1, Math.floor((iw + 2) / sx)), ny = Math.max(1, Math.floor((ih + 1) / sy)), ox = ix + Math.floor((iw - nx * sx + 2) / 2);
    for (let j = ny - 1; j >= 0; j--) for (let i = 0; i < nx; i++) {
      const n = (j * nx + i) % Math.min(b.cells.length, nx * ny), v = b.cells[n], x = ox + i * sx, y = base - 5 - j * sy - (v > 0.45 ? 2 : v > 0.25 ? 1 : 0);
      const c = v > 0.45 ? 4 : v > 0.2 ? 3 : 2;
      put(x + 1, y, v > 0.45 ? 5 : 3, 2, 2); put(x, y + 3, c, 4, 3);
      if (v > 0.5) put(x + 1, y - 3, 5, 2, 2);
    }
    for (let i = 0; i < b.cells.length; i++) b.cells[i] *= 0.955;
  } else {
    // A safe: the dial turns with each deposit and the bolts light as it fills.
    if (b.level >= 1) b.level = 0;
    const s = Math.min(iw, ih) - 3, sx = ix + Math.floor((iw - s) / 2), sy = base - s - 1, r = s / 2 - 3, cx = sx + s / 2, cy = sy + s / 2;
    put(sx + 2, sy + s, 2, 3, 2); put(sx + s - 5, sy + s, 2, 3, 2);
    put(sx, sy, 3, s, s); put(sx + 1, sy + 1, 1, s - 2, s - 2);
    for (let q = 0; q < 2; q++) put(sx - 1, sy + (q ? s - 8 : 4), 4, 2, 4);
    b.spin *= 0.95; b.lift += b.spin * 0.16;
    for (let a = 0; a < 48; a++) { const t = (a / 48) * Math.PI * 2; put(cx + Math.cos(t - Math.PI / 2) * r - 0.5, cy + Math.sin(t - Math.PI / 2) * r - 0.5, a / 48 < b.level ? 4 : 2); }
    for (let q = 0; q < 4; q++) { const t = b.lift + (q * Math.PI) / 2; for (let d = 1; d < r - 1; d++) put(cx + Math.cos(t) * d - 0.5, cy + Math.sin(t) * d - 0.5, q ? 3 : 5); }
    put(cx - 1, cy - 1, 5, 2, 2);
  }
}

/* ---------- the splitter on the home page ---------- */
const KEYS: Cut[] = ["wallet", "burn", "holders", "liquidity", "vault"];
type Coin = { k: number; x: number; y: number; vx: number; vy: number; end: number };
export type MachineState = { bins: Bin[]; coins: Coin[]; flash: number; queue: number; x: number; job: Cut | null; next: Cut | null; t: number; left: number; tax: number; note: { k: number; text: string; t: number } | null };
export const machine = (): MachineState => ({ bins: KEYS.map(bin), coins: [], flash: 0, queue: 0, x: -1, job: null, next: null, t: 0, left: 0, tax: 0, note: null });
/** Drops `n` coins of tax in at the top. The pig catches them next time it is in the middle. */
export const feed = (m: MachineState, n: number) => { m.queue = Math.min(12, m.queue + n); };
const DIGITS: Record<string, string[]> = { "0": ["###", "#.#", "#.#", "#.#", "###"], "1": [".#.", "##.", ".#.", ".#.", "###"], "2": ["###", "..#", "###", "#..", "###"], "3": ["###", "..#", ".##", "..#", "###"], "4": ["#.#", "#.#", "###", "..#", "..#"], "5": ["###", "#..", "###", "..#", "###"], "6": ["###", "#..", "###", "#.#", "###"], "7": ["###", "..#", ".#.", ".#.", ".#."], "8": ["###", "#.#", "###", "#.#", "###"], "9": ["###", "#.#", "###", "..#", "###"], "+": ["...", ".#.", "###", ".#.", "..."], ".": [".", ".", ".", ".", "#"] };
const wide = (t: string) => [...t].reduce((n, c) => n + DIGITS[c][0].length + 1, -1);
function digits(put: Put, t: string, x: number, y: number, s: number) {
  for (const c of t) { DIGITS[c].forEach((r, j) => [...r].forEach((q, i) => q === "#" && put(x + i, y + j, s))); x += DIGITS[c][0].length + 1; }
}
/** A coin turning as it falls. */
function coin(put: Put, x: number, y: number, f: number) {
  const w = [4, 2, 1, 2][(f >> 1) & 3], l = Math.round(x) + ((4 - w) >> 1);
  if (w === 4) { put(l + 1, y, 5, 2, 4); put(l, y + 1, 5, 4, 2); put(l + 2, y + 1, 3, 1, 2); } else put(l, y, w === 1 ? 4 : 5, w, 4);
}
const CLOUDS = [[0.1, 5, 14, 0.05], [0.42, 24, 20, 0.08], [0.7, 11, 16, 0.06], [0.93, 32, 12, 0.1]];
/** The pig catches the tax in the middle, then carries each route its share. `m.next` says where to go. */
export const machineScene = (m: MachineState, share: () => Record<Cut, number>): Frame => (put, cols, rows, f) => {
  const s = share(), n = KEYS.length, mid = cols / 2, slot = cols / n, bw = Math.floor(slot) - 3, binTop = Math.max(50, Math.round(rows * 0.5)), binH = rows - binTop;
  const cx = (i: number) => Math.floor(slot * (i + 0.5));
  if (m.x < 0) m.x = mid;
  if (m.next !== m.job) { m.job = m.next; m.t = 0; m.left = m.job ? Math.max(3, Math.min(11, Math.round(s[m.job] / 550))) : 0; }
  m.t++; m.flash *= 0.88;
  for (const [x, y, w, v] of CLOUDS) { const l = ((x * cols - f * v) % (cols + 40) + cols + 40) % (cols + 40) - 24; put(l, y + 3, 1, w, 3); put(l + 3, y, 1, w * 0.5, 3); }
  const to = m.job ? KEYS.indexOf(m.job) : -1, aim = to < 0 ? mid : Math.max(27, Math.min(cols - 27, cx(to))), was = m.x;
  m.x += (aim - m.x) * 0.17;
  const px = Math.round(m.x), py = 3 + (m.flash > 0.45 ? 1 : 0), dash = Math.abs(m.x - was);
  // Tax falling into the slot on its back.
  if (!m.job && m.queue > 0 && m.t > 5 && f % 3 === 0) { m.queue--; m.coins.push({ k: -1, x: px - 2, y: -5, vx: 0, vy: 1.6, end: py + 7 }); }
  // Its share for the route it is over.
  if (to >= 0 && m.left > 0 && m.t > 5 && Math.abs(aim - m.x) < 5 && f % 2 === 0) {
    m.left--;
    const y = py + 36, end = binTop + binH * 0.42, x = px - 2 + (Math.random() * 8 - 4), T = Math.sqrt((2 * (end - y)) / 0.3);
    m.coins.push({ k: to, x, y, vx: (cx(to) - 2 + (Math.random() - 0.5) * bw * 0.5 - x) / T, vy: 0, end });
  }
  KEYS.forEach((k, i) => {
    const x = cx(i) - Math.floor(bw / 2), on = s[k] > 0;
    drawBin(k, m.bins[i], put, x, binTop, bw, binH, f, on);
    if (!on) return;
    const c = to === i ? 4 : 2;
    put(x, binTop, c, 1, binH); put(x + bw - 1, binTop, c, 1, binH); put(x - 1, binTop, c, 3, 2); put(x + bw - 2, binTop, c, 3, 2);
  });
  const land: Coin[] = [];
  for (const c of m.coins) {
    c.x = c.k < 0 ? px - 2 : c.x + c.vx; c.y += c.vy; c.vy += 0.3;
    if (c.y >= c.end) land.push(c); else coin(put, c.x, c.y, f);
  }
  for (const c of land) {
    if (c.k < 0) { m.flash = 1; continue; }
    const k = KEYS[c.k];
    if (s[k] > 0) hit(k, m.bins[c.k]);
    if (m.note?.k !== c.k && m.tax > 0) m.note = { k: c.k, t: 0, text: `+${((m.tax * s[k]) / 10_000).toFixed(3)}` };
  }
  m.coins = m.coins.filter((c) => !land.includes(c));
  if (dash > 1.2) for (let i = 0; i < 4; i++) put(px - Math.sign(aim - was) * (24 + i * 5 + (f % 3)), 14 + i * 6, 2, 5, 1);
  for (const [x, y, w, c] of PIG[(f >> 1) % 16]) put(px - PIG_MID + x, py + y, c, w);
  if (m.note) {
    const w = wide(m.note.text), x = Math.max(2, Math.min(cols - w - 2, cx(m.note.k) - (w >> 1))), y = binTop + 9 - Math.min(5, m.note.t);
    put(x - 2, y - 2, 0, w + 4, 9); digits(put, m.note.text, x, y, 5);
    if (++m.note.t > 34) m.note = null;
  }
};
/** A single route, for the coin page. `pulse` changes when a payout lands. */
export function RouteScene({ k, pulse = 0 }: { k: Cut; pulse?: number }) {
  const b = useRef(bin()), was = useRef(pulse);
  if (was.current !== pulse) { was.current = pulse; for (let i = 0; i < 4; i++) hit(k, b.current); }
  return <Pixels className="routepix" cell={3} scene={(put, c, r, f) => { if (f % 34 === 0) hit(k, b.current); drawBin(k, b.current, put, 0, -2, c, r + 2, f, true); }} />;
}

/* ---------- vault templates ---------- */
const GLYPHS = [["###", "#.#", "###"], ["#.#", ".#.", "#.#"], [".#.", "###", ".#."], ["##.", ".##", "##."], ["#.#", "###", "#.#"], ["###", "..#", "###"]];
const glyph = (put: Put, g: number, x: number, y: number, s: number, z: number) => GLYPHS[((g % 6) + 6) % 6].forEach((r, j) => [...r].forEach((c, i) => c === "#" && put(x + i * z, y + j * z, s, z, z)));
const SCENES: Record<string, (put: Put, c: number, r: number, f: number) => void> = {
  split(put, c, r, f) {
    const n = 5, mid = Math.floor(c / 2), gap = c / n, y1 = Math.floor(r * 0.42), box = 9;
    put(mid - 1, 0, 1, 2, y1); put(gap / 2, y1, 1, gap * (n - 1), 2);
    for (let i = 0; i < n; i++) {
      const x = Math.floor(gap * (i + 0.5)), by = r - box - 3, t = (f * 1.4 + i * 17) % 95, reach = y1 + Math.abs(x - mid);
      put(x - 1, y1, 1, 2, by - y1);
      const lit = t > reach + (by - y1) && t < reach + (by - y1) + 14;
      put(x - 5, by, lit ? 5 : 3, 11, box); put(x - 4, by + 1, lit ? 4 : 0, 9, box - 2); put(x + 2, by + 3, lit ? 5 : 3, 4, 3);
      const [px, py] = t < y1 ? [mid, t] : t < reach ? [mid + Math.sign(x - mid) * (t - y1), y1] : [x, y1 + t - reach];
      if (t < reach + by - y1) put(px - 1, py, 5, 2, 2);
    }
  },
  giveaway(put, c, r, f) {
    const p = f % 84, w = 24, x = Math.floor(c / 2 - w / 2), y = r - 17, open = p > 26 && p < 66, shake = p > 14 && p <= 26 ? (p % 4 < 2 ? -1 : 1) : 0;
    put(x + shake, y, 3, w, 15); put(x + shake + 1, y + 1, 1, w - 2, 13); put(x + shake + w / 2 - 2, y, 4, 4, 15);
    const ly = open ? y - 11 : y - 5, lx = x - 2 + shake + (open ? 7 : 0);
    put(lx, ly, 4, w + 4, 5); put(lx + w / 2, ly, 5, 4, 5); put(lx + w / 2 - 4, ly - 4, 4, 5, 3); put(lx + w / 2 + 3, ly - 4, 4, 5, 3);
    if (open) { const t = p - 27, dir = Math.floor(f / 84) % 2 ? 1 : -1; const cx = c / 2 + dir * t * 1.25, cy = y - 4 - t * 1.9 + t * t * 0.062; put(cx - 2, cy - 1, 4, 6, 4); put(cx - 1, cy - 2, 4, 4, 6); put(cx, cy - 1, 5, 2, 4); }
  },
  draw(put, c, r, f) {
    const p = f % 130, w = 19, gap = 4, x0 = Math.floor((c - w * 3 - gap * 2) / 2), y0 = Math.floor(r / 2) - 14, seed = Math.floor(f / 130), stop = [44, 64, 84], win = p > 90;
    for (let i = 0; i < 3; i++) {
      const x = x0 + i * (w + gap);
      put(x, y0, win && p % 8 < 4 ? 5 : 3, w, 28); put(x + 1, y0 + 1, 0, w - 2, 26);
      const done = p >= stop[i], off = done ? 0 : (p * (5 - i)) % 16;
      for (let k = -1; k < 2; k++) { const y = y0 + 9 + k * 16 + off; for (let j = 0; j < 1; j++) if (y > y0 && y + 9 < y0 + 28) glyph(put, done ? (k === 0 ? seed : seed + k + i) : Math.floor(p / 3) + k + i * 2, x + 5, y, done && k === 0 ? (win ? 5 : 4) : 2, 3); }
    }
    if (win) for (let i = 0; i < 16; i++) { const a = i * 0.39 + seed, d = (p - 90) * 1.7 + (i % 3) * 5; put(c / 2 + Math.cos(a) * d * 1.5, r / 2 + Math.sin(a) * d * 0.8, i % 2 ? 4 : 5, 2, 2); }
  },
  timelock(put, c, r, f) {
    // Fills up day by day, then the shackle springs open and a coin lifts out.
    const p = f % 170, fill = Math.min(1, p / 112), open = p > 118, w = 28, x = Math.floor(c / 2) - w / 2, y = r - 22, up = open ? Math.min(5, p - 118) : 0, h = Math.floor(fill * 18);
    const sy = y - 13 - up;
    put(x + 7, sy, 4, 14, 1); put(x + 5, sy + 1, 4, 18, 3); put(x + 4, sy + 3, 4, 4, 10 + up); put(x + w - 8, sy + 3, 4, 4, open ? 5 : 10);
    put(x, y, open ? 5 : 4, w, 22); put(x + 1, y + 1, 1, w - 2, 20);
    for (let j = 0; j < h; j++) for (let i = 0; i < w - 4; i++) put(x + 2 + i, y + 19 - j, j === h - 1 ? 5 : (i + j) % 2 ? 3 : 4);
    put(x + 11, y + 6, 0, 6, 5); put(x + 12, y + 5, 0, 4, 7); put(x + 13, y + 11, 0, 2, 5);
    if (p > 124) { const t = Math.min(16, (p - 124) * 0.8), cx = c / 2 + 22; put(cx - 3, y + 8 - t, 4, 6, 4); put(cx - 2, y + 7 - t, 4, 4, 6); put(cx - 1, y + 8 - t, 5, 2, 4); }
  },
};
/** The docs picture: one line of work splits in two, and the pig runs down the new branch. */
export const ForkScene = () => <Pixels className="forkpix" cell={4} label="Flap's design carries on along one line while a second line branches off to Flappy" scene={(put, c, r, f) => {
  const x = Math.floor(c * 0.3), top = Math.floor(r * 0.28), low = Math.floor(r * 0.72), end = c - 26;
  put(0, top, 2, c, 2); put(x, top, 3, 2, low - top + 2); put(x, low, 3, end - x, 2);
  for (const n of [0.08, 0.2]) { put(c * n - 2, top - 2, 3, 6, 6); put(c * n, top, 0, 2, 2); }
  put(x - 2, top - 2, 4, 6, 6); put(x, top, 0, 2, 2);
  const drop = low - top, run = x + drop + end - x;
  for (let i = 0; i < 9; i++) {
    const t = (f * 1.3 + (i * run) / 9) % run;
    if (t < x) put(t, top, 4, 3, 2); else if (t < x + drop) put(x, top + t - x, 4, 2, 3); else put(x + t - x - drop, low, 5, 3, 2);
    const u = (f * 0.7 + (i * (c - x)) / 5) % (c - x); if (i < 5) put(x + u, top, 3, 3, 2);
  }
  const bob = f % 12 < 6 ? 0 : 1;
  MARK.forEach((row, y) => [...row].forEach((k, q) => k !== "." && put(end + 2 + q, low - 7 + y + bob, k === "#" ? 3 : Number(k))));
}} />;
/** A podium with a pig on top, and coins dropping into it from every side. */
SCENES.season = (put, c, r, f) => {
  const w = Math.floor(c / 5), x = Math.floor(c / 2 - w * 1.5), tall = [Math.floor(r * 0.3), Math.floor(r * 0.42), Math.floor(r * 0.2)];
  for (let i = 0; i < 9; i++) { const t = (f * 0.9 + i * 23) % (r + 14); put((i * 41) % c, t - 7, i % 3 ? 3 : 4, 2, 2); }
  tall.forEach((h, i) => { put(x + i * w, r - h, i === 1 ? 4 : 3, w - 1, h); put(x + i * w, r - h, 5, w - 1, 1); for (let y = r - h + 3; y < r; y += 4) for (let q = (y >> 2) & 1 ? 1 : 3; q < w - 2; q += 4) put(x + i * w + q, y, 2); });
  const bob = f % 24 < 12 ? 0 : 1;
  MARK.forEach((row, j) => [...row].forEach((k, i) => { if (k !== "." && k !== "#") put(x + w + (w >> 1) - 9 + i, r - tall[1] - 15 + j - bob, Number(k)); }));
};
export const VaultScene = ({ id }: { id: string }) => <Pixels className="vaultpix" cell={4} scene={SCENES[id] ?? SCENES.split} />;

/* ---------- the footer: a pig banking coins in its own name ---------- */
type Bank = { x: number; y: number; vy: number; level: number[]; flash: number[]; coins: { x: number; y: number; v: number; k: number }[]; queue: number; flaps: number; beat: number };
/** Coins fill each letter. A full letter pays out: it flashes, empties and starts again. */
export function BankScene({ beat, flaps }: { beat: number; flaps: { current: number } }) {
  const s = useRef<Bank>({ x: -18, y: 4, vy: 0, level: [0.62, 0.3, 0.8, 0.45, 0.7, 0.22], flash: Array(6).fill(0), coins: [], queue: 0, flaps: 0, beat });
  const wide = typeof innerWidth === "number" ? innerWidth : 1200;
  return <Pixels className="bankpix" cell={wide > 1000 ? 4 : wide > 640 ? 3 : 2} scene={(put, c, r, f) => {
    const b = s.current, z = Math.max(2, Math.min(Math.floor((c - 4) / 36), Math.floor((r - 24) / 5))), tall = 5 * z, left = Math.floor((c - 36 * z) / 2), top = r - tall;
    if (b.beat !== beat) { b.beat = beat; b.queue += 5; }
    if (b.flaps !== flaps.current) { b.flaps = flaps.current; b.vy = -1.7; b.queue += 4; }
    const surface = (k: number, x: number) => r - b.level[k] * tall + Math.sin(x * 0.9 + f * 0.16) * 0.9;
    WORD.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch !== "#") return;
      const k = Math.min(5, Math.floor(i / 6)), x = left + i * z, line = surface(k, i);
      for (let y = top + j * z; y < top + (j + 1) * z; y++) {
        const d = y - line;
        put(x, y, b.flash[k] > 0 ? (b.flash[k] % 6 < 3 ? 5 : 4) : d < 0 ? 2 : d < 1 ? 5 : d < 3 ? 4 : 3, z, 1);
        if (d >= 3 && b.flash[k] <= 0 && y % 4 === 0) for (let q = (y >> 2) & 1 ? 0 : 2; q < z; q += 4) put(x + q, y, 2);
      }
    }));
    b.x += 1.05; if (b.x > c + 6) b.x = -20;
    b.vy += 0.09; b.y += b.vy;
    if (b.y > top - 18) { b.y = top - 18; b.vy = -0.95; }
    if (b.y < 0) { b.y = 0; b.vy = 0.1; }
    const at = Math.floor((b.x + 9 - left) / z), over = at >= 0 && at < 36 && WORD[0][at] === "#";
    if (over && (f % 16 === 0 || (b.queue > 0 && f % 3 === 0))) { if (b.queue > 0) b.queue--; b.coins.push({ x: b.x + 8, y: b.y + 13, v: 0.4, k: Math.min(5, Math.floor(at / 6)) }); }
    for (const o of b.coins) {
      o.v += 0.14; o.y += o.v;
      const line = Math.max(top, surface(o.k, 0));
      if (o.y >= line - 2) { o.y = 1e4; if (b.flash[o.k] <= 0) b.level[o.k] += 0.035; }
      else { put(o.x, o.y, 4, 4, 4); put(o.x + 1, o.y + 1, 5, 2, 2); }
    }
    b.coins = b.coins.filter((o) => o.y < 1e4);
    b.level.forEach((v, k) => { if (b.flash[k] > 0) { if (--b.flash[k] === 0) b.level[k] = 0.06; } else if (v >= 1) b.flash[k] = 24; });
    MARK.forEach((row, j) => [...row].forEach((k, i) => { if (k !== ".") put(b.x + i, b.y + j + (k === "#" && b.vy < 0 ? 1 : 0), k === "#" ? 3 : Number(k)); }));
  }} />;
}
