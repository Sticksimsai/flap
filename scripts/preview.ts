/** Saves sample data from a running `SAMPLE_DATA=1 npm start`, builds the preview, and folds it into one file. */
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const at = "http://localhost:3000", get = async (p: string) => (await fetch(at + p)).json() as any;
async function main() {
  const pics = new Map<string, string>();
  const pic = async (u: string) => { if (!pics.has(u)) pics.set(u, `data:image/svg+xml;base64,${Buffer.from(await (await fetch(at + u)).arrayBuffer()).toString("base64")}`); return pics.get(u)!; };
  const coins = await get("/api/coins"), live = await get("/api/live"), detail: any = {};
  for (const c of coins) { const d = await get(`/api/coins/${c.mint}`); d.image = c.image = await pic(c.image); d.prices = d.prices.filter((_: any, i: number) => i % 2 === 0); detail[c.mint] = d; }
  for (const r of live) r.image = await pic(r.image);
  writeFileSync("web/src/preview-data.json", JSON.stringify({ savedAt: Date.now(), status: await get("/api/status"), pairs: await get("/api/pairs"), coins, live, detail }));
  execSync("npx vite build --config web/vite.preview.mts", { stdio: "inherit" });
  const dir = "dist-preview/assets/", f = readdirSync(dir), js = readFileSync(dir + f.find((x) => x.endsWith(".js")), "utf8"), css = readFileSync(dir + f.find((x) => x.endsWith(".css")), "utf8");
  const icon = `data:image/svg+xml;base64,${readFileSync("web/public/mark.svg").toString("base64")}`;
  const about = `<meta name="claude:search" content="Design preview of Flappy, a coin launchpad on Pump.fun where each trade's fee is split between burns, holders, liquidity and vaults. Browse sample coins on a live board of cards, open a coin, and drag the split on the launch page. Black and green pixel-art look with animated pixel scenes. All coins and numbers are samples.">`;
  const html = readFileSync("dist-preview/index.html", "utf8")
    .replace(/<script type="module"[^>]*><\/script>/, "").replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`).replace("/mark.svg", icon)
    .replace("</title>", () => `</title>${about}`).replace("</body>", () => `<script type="module">${js.replace(/<\/script/g, "<\\/script")}</script></body>`);
  writeFileSync("dist-preview/flappy-preview.html", html);
  console.log(`dist-preview/flappy-preview.html ${(html.length / 1024).toFixed(0)} KB`);
}
main().catch((e) => { console.error(e); process.exit(1); });
