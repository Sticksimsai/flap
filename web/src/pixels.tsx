import { useEffect, useRef } from "react";
import type { Cut } from "./lib";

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
  if (k === "holders") for (let i = 0; i < 3; i++) b.cells[Math.floor(Math.random() * b.cells.length)] = 1;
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
    for (let x = 0; x < iw; x++) b.fire[(fh - 1) * iw + x] = Math.random() < 0.55 + b.heat * 0.45 ? 14 + b.heat * 18 : 4;
    for (let y = 0; y < fh - 1; y++) for (let x = 0; x < iw; x++) {
      const v = b.fire[(y + 1) * iw + Math.max(0, Math.min(iw - 1, x + Math.floor(Math.random() * 3) - 1))];
      b.fire[y * iw + x] = Math.max(0, v - Math.floor(Math.random() * 2.35));
    }
    for (let y = 0; y < fh; y++) for (let x = 0; x < iw; x++) { const v = b.fire[y * iw + x]; if (v > 1) put(ix + x, base - fh + 1 + y, v > 24 ? 5 : v > 13 ? 4 : v > 7 ? 3 : v > 3 ? 2 : 1); }
  } else if (k === "wallet") {
    // Notes pile up, then the whole stack is lifted out.
    if (b.level >= 1) { b.lift += 1.6; if (b.lift > h) { b.lift = 0; b.level = 0.05; } }
    const n = Math.floor(Math.min(1, b.level) * (ih / 4));
    for (let i = 0; i < n; i++) { const y = base - 2 - i * 4 - b.lift; if (y > y0) { put(ix + 1 + (i % 2), y, 5, iw - 3, 3); put(ix + iw / 2 - 1, y + 1, 2, 2, 1); } }
  } else if (k === "liquidity") {
    b.wave *= 0.965; if (b.level > 0.84) b.level = 0.84; b.level = Math.max(0.3, b.level - 0.0009);
    for (let x = 0; x < iw; x++) {
      const top = Math.round(base - ih * b.level + Math.sin(x * 0.42 + f * 0.22) * (0.8 + b.wave * 2) + Math.sin(x * 0.19 - f * 0.13) * 0.9);
      for (let y = Math.max(y0 + 1, top); y <= base; y++) { const d = y - top; put(ix + x, y, d === 0 ? 5 : d < 3 ? 4 : DITHER[y & 1][x & 1] < 4 - d / 5 ? 3 : 2); }
    }
  } else if (k === "holders") {
    // A crowd of wallets. The ones just paid light up and fade.
    const step = 5, nx = Math.max(1, Math.floor((iw + 1) / step)), ny = Math.max(1, Math.floor(ih / step)), ox = ix + Math.floor((iw - nx * step + 1) / 2);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const n = (j * nx + i) % b.cells.length, v = b.cells[n], x = ox + i * step, y = base - 4 - j * step;
      const s = v > 0.75 ? 5 : v > 0.45 ? 4 : v > 0.15 ? 3 : 1;
      put(x + 1, y, s, 2, 1); put(x, y + 2, s, 4, 2);
    }
    for (let i = 0; i < b.cells.length; i++) b.cells[i] *= 0.955;
  } else {
    // A safe: the dial turns with each deposit and the bolts light as it fills.
    if (b.level >= 1) b.level = 0;
    const s = Math.min(iw, ih) - 2, sx = ix + Math.floor((iw - s) / 2), sy = base - s, r = s / 2 - 3, cx = sx + s / 2, cy = sy + s / 2;
    put(sx, sy, 2, s, s); put(sx + 1, sy + 1, 0, s - 2, s - 2);
    b.spin *= 0.95; b.lift += b.spin * 0.16;
    for (let a = 0; a < 48; a++) { const t = (a / 48) * Math.PI * 2; put(cx + Math.cos(t - Math.PI / 2) * r - 0.5, cy + Math.sin(t - Math.PI / 2) * r - 0.5, a / 48 < b.level ? 4 : 1); }
    for (let q = 0; q < 4; q++) { const t = b.lift + (q * Math.PI) / 2; for (let d = 1; d < r - 1; d++) put(cx + Math.cos(t) * d - 0.5, cy + Math.sin(t) * d - 0.5, q ? 3 : 5); }
    put(cx - 1, cy - 1, 5, 2, 2);
  }
}

/* ---------- the splitter on the home page ---------- */
const KEYS: Cut[] = ["wallet", "burn", "holders", "liquidity", "vault"];
type Bit = { k: number; x: number; y: number; leg: 0 | 1 | 2 | 3; px: number; py: number; v: number };
export type MachineState = { bits: Bit[]; bins: Bin[]; flash: number; queue: number };
export const machine = (): MachineState => ({ bits: [], bins: KEYS.map(bin), flash: 0, queue: 0 });
/** Drops `n` bits of tax in at the top. */
export const feed = (m: MachineState, n: number) => { m.queue += n; m.flash = 1; };
export const machineScene = (m: MachineState, share: () => Record<Cut, number>): Frame => (put, cols, rows, f) => {
  const s = share(), n = KEYS.length, mid = Math.floor(cols / 2), slot = cols / n, bw = Math.floor(slot) - 3;
  const z = cols > 110 ? 2 : 1, markH = MARK.length * z, top = 7, bus = top + markH + 5, binTop = bus + 8, binH = rows - binTop;
  const cx = (i: number) => Math.floor(slot * (i + 0.5));
  m.flash *= 0.9;
  // Pipes, drawn only to the routes in use.
  put(mid - 1, 0, 1, 3, top); put(mid - 1, top + markH, 1, 3, bus - top - markH);
  const on = KEYS.map((k) => s[k] > 0), xs = on.flatMap((o, i) => (o ? [cx(i)] : [])).concat(mid), lo = Math.min(...xs), hi = Math.max(...xs);
  put(lo - 1, bus, 1, hi - lo + 3, 3);
  KEYS.forEach((k, i) => { if (s[k] > 0) put(cx(i) - 1, bus, 1, 3, binTop - bus); });
  // The pig is the machine: tax goes in the top, and it jolts each time a trade lands.
  const jolt = m.flash > 0.2 ? f % 2 : 0;
  const up = f % 14 < 7, left = mid - 9 * z;
  // Two wings, beating faster when there is money coming through.
  for (const s of [0, 1]) for (let i = 0; i < 9; i++) for (let q = 0; q < 3; q++) {
    const wx = s ? left + (17 + i) * z : left - i * z, wy = top + jolt + (7 + (up ? -i * 0.75 : i * 0.45) + q * 1.6) * z;
    if (i < 9 - q * 2) put(wx, wy, q === 0 ? 5 : q === 1 ? 4 : 3, z, Math.ceil(1.6 * z));
  }
  MARK.forEach((row, y) => [...row].forEach((c, x) => { if (c !== "." && c !== "#") put(left + x * z, top + y * z + jolt, Number(c), z, z); }));
  if (m.queue > 0 && f % 2 === 0) {
    m.queue--;
    let r = Math.random() * 10_000, k = 0;
    while (k < n - 1 && (r -= s[KEYS[k]]) > 0) k++;
    if (!s[KEYS[k]]) k = KEYS.findIndex((q) => s[q] > 0);
    m.bits.push({ k, x: mid, y: 0, leg: 0, px: mid, py: 0, v: 1.6 + Math.random() * 0.7 });
  }
  for (const b of m.bits) {
    b.px = b.x; b.py = b.y;
    if (b.leg === 0) { b.y += b.v; if (b.y >= bus + 1) { b.y = bus + 1; b.leg = 1; } }
    else if (b.leg === 1) { const d = cx(b.k) - b.x; if (Math.abs(d) <= b.v * 1.3) { b.x = cx(b.k); b.leg = 2; } else b.x += Math.sign(d) * b.v * 1.3; }
    else { b.y += b.v; if (b.y >= binTop + 3) { b.leg = 3; hit(KEYS[b.k], m.bins[b.k]); } }
    if (b.y < top + 2 || b.y > top + markH - 1) { put(b.px, b.py, 3, 2, 2); put(b.x, b.y, 5, 2, 2); }
  }
  m.bits = m.bits.filter((b) => b.leg < 3);
  KEYS.forEach((k, i) => drawBin(k, m.bins[i], put, cx(i) - Math.floor(bw / 2), binTop, bw, binH, f, s[k] > 0));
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
