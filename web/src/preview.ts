/** Stands in for the server in the shareable preview. Everything here is sample data. */
import saved from "./preview-data.json";
const db: any = saved, age = Date.now() - db.savedAt;
const later = (r: any) => ({ ...r, created_at: new Date(new Date(r.created_at).getTime() + age).toISOString() });
const coins: any[] = db.coins.map((c: any) => ({ ...c, launched_at: new Date(new Date(c.launched_at).getTime() + age).toISOString(), last: c.last && later(c.last) }));
let live: any[] = db.live.map(later), id = live[0].id;
for (const c of coins) { const d = db.detail[c.mint]; d.receipts = d.receipts.map(later); d.prices = d.prices.map((p: any) => ({ ...p, t: p.t + Math.floor(age / 60000) * 60 })); if (d.vault.nextDraw) d.vault.nextDraw = new Date(Date.now() + 5 * 3600_000).toISOString(); }
const pay: Record<string, [string, number]> = { burn: ["burn", 3e11], holders: ["pay", 0.4], liquidity: ["deposit", 0.3], collect: ["collect", 0.8] };
setInterval(() => {
  if (document.hidden) return;
  const c = coins[Math.floor(Math.random() * coins.length)], d = db.detail[c.mint], routes = c.shares.map((s: any) => s.route).filter((r: string) => pay[r]);
  const route = routes[Math.floor(Math.random() * routes.length)] ?? "collect", [kind, size] = pay[route], unit = kind === "burn" ? 1 : 10 ** c.quote_decimals * (c.quote_symbol === "SOL" ? 1 : 140);
  const r = { id: ++id, mint: c.mint, route, kind, asset: kind === "burn" ? "coin" : "quote", amount: String(Math.floor(size * unit * (0.4 + Math.random()))), recipients: kind === "pay" ? 16 : 1, created_at: new Date().toISOString(), symbol: c.symbol, image: c.image, quote_symbol: c.quote_symbol, quote_decimals: c.quote_decimals, note: "", status: "confirmed" };
  const k = 1 + (Math.random() - 0.46) * 0.05;
  for (const o of [c, d]) { o.price *= k; o.mcap *= k; o.mcap_usd *= k; o.change_24h += (k - 1) * 100; }
  c.spark = [...c.spark.slice(1), c.price]; c.last = r; live = [r, ...live].slice(0, 20); d.receipts = [r, ...d.receipts].slice(0, 60);
  d.prices = [...d.prices, { t: Math.floor(Date.now() / 60000) * 60, price: c.price }];
  const t = d.totals.find((x: any) => x.route === route && x.kind === kind); if (t) t.amount = String(Number(t.amount) + Number(r.amount));
}, 3600);
export async function answer(path: string, body?: unknown): Promise<any> {
  if (body !== undefined) throw new Error("This is a design preview, so nothing is sent.");
  const [p, qs] = path.split("?"), q = new URLSearchParams(qs);
  if (p === "/status") return db.status;
  if (p === "/season") { const now = Date.now(), len = 3 * 3600_000, start = Math.floor(now / len) * len; return { host: "flappy.tools", number: 1, seasonEnds: start + 6 * 86400_000, start, end: start + len, hours: 3, need: 0.1, leastPot: "50000000", prizes: [30, 20, 14, 10, 8, 6, 4, 3, 3, 2], paying: true, pot: "1840000000", wallet: null, board: [], rounds: [], earners: [], coins: [] }; }
  if (p === "/pairs") return db.pairs;
  if (p === "/live") return live;
  if (p === "/coins") {
    const s = (q.get("q") ?? "").toLowerCase(), by = { live: (c: any) => c.last?.id ?? 0, mcap: (c: any) => c.mcap_usd, volume: (c: any) => c.volume_24h, new: (c: any) => +new Date(c.launched_at) }[q.get("sort") ?? "live"]!;
    return coins.filter((c) => `${c.symbol} ${c.name} ${c.mint}`.toLowerCase().includes(s)).sort((a, b) => by(b) - by(a)).map((c) => ({ ...c }));
  }
  const d = db.detail[p.split("/")[2]];
  if (d && p.split("/").length === 3) return { ...d };
  throw new Error("That isn't part of the preview.");
}
