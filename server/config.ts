const env = process.env;
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export const config = {
  port: num(env.PORT, 3000),
  siteUrl: (env.SITE_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${num(env.PORT, 3000)}`).replace(/\/$/, ""),
  databaseUrl: env.DATABASE_URL || "",
  rpcUrl: env.RPC_URL || "",
  /** At least 32 random characters. Every vault wallet is derived from it. Losing it loses the vaults. */
  masterSeed: env.MASTER_SEED || "",
  lookupTable: env.LOOKUP_TABLE || "",
  platformWallet: env.PLATFORM_WALLET || "",
  platformBps: Math.max(0, Math.min(2000, num(env.PLATFORM_BPS, 0))),
  /** How many "flappy" addresses to keep ready. */
  vanityStock: num(env.VANITY_STOCK, 40),
  /** Share of one CPU core the finder may use. */
  vanityPercent: Math.max(1, Math.min(100, num(env.VANITY_PERCENT, 20))),
  keeperEvery: Math.max(30, num(env.KEEPER_SECONDS, 60)) * 1000,
  keeperOn: env.KEEPER !== "off",
  /** Fills the board with made-up coins, marked as samples. For local previews only. */
  sample: env.SAMPLE_DATA === "1" && env.NODE_ENV !== "production",
};
/** Launches need a real database: without one, a restart would forget who is owed what. */
const durable = () => Boolean(config.databaseUrl) || process.env.NODE_ENV !== "production";
export const chainReady = () => durable() && Boolean(config.rpcUrl && config.masterSeed.length >= 32);
