import { PublicKey } from "@solana/web3.js";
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
  platformWallet: (env.PLATFORM_WALLET || "").trim(),
  /** The platform's cut of every trade, taken out of the coin's tax. 50 = 0.5%. */
  platformBps: num(env.PLATFORM_BPS, 0),
  /** SOL and USDC pairs, where Pump.fun sets the rate: the platform's share of the tax. 1000 = 10%. */
  platformSolBps: num(env.PLATFORM_SOL_BPS, 0),
  /** How many "flappy" addresses to keep ready. */
  vanityStock: num(env.VANITY_STOCK, 40),
  /** Share of one CPU core the finder may use. */
  vanityPercent: Math.max(1, Math.min(100, num(env.VANITY_PERCENT, 20))),
  /** Hours in a season round, and what a pilot has to hold, in SOL, to be paid. */
  seasonHours: Math.max(1, Math.min(24, Math.round(num(env.SEASON_HOURS, 3)))),
  seasonMinSol: Math.max(0.01, num(env.SEASON_MIN_SOL, 0.1)),
  /** "off" pauses season payouts. The pot keeps filling. */
  seasonOn: env.SEASON !== "off",
  /** Wallets that can't be paid from the season pot, separated by commas. */
  seasonBlock: new Set((env.SEASON_BLOCK || "").split(",").map((s) => s.trim()).filter(Boolean)),
  keeperEvery: Math.max(30, num(env.KEEPER_SECONDS, 60)) * 1000,
  keeperOn: env.KEEPER !== "off",
  /** Fills the board with made-up coins, marked as samples. For local previews only. */
  sample: env.SAMPLE_DATA === "1" && env.NODE_ENV !== "production",
};
/** Launches need a real database: without one, a restart would forget who is owed what. */
const durable = () => Boolean(config.databaseUrl) || process.env.NODE_ENV !== "production";
export const chainReady = () => durable() && Boolean(config.rpcUrl && config.masterSeed.length >= 32);

/** What the platform charges. Any mistake is a problem to fix, never a silent zero: a coin's split can't be corrected later. */
export const platformFee = () => ({ tradeBps: config.platformBps, setRateShareBps: config.platformSolBps });
export function platformProblem(): string | null {
  const whole = (v: string | undefined) => !v || /^\d+$/.test(v.trim());
  if (!whole(env.PLATFORM_BPS) || config.platformBps > 100) return "PLATFORM_BPS must be a whole number from 0 to 100. 50 means 0.5% of every trade.";
  if (!whole(env.PLATFORM_SOL_BPS) || config.platformSolBps > 5000) return "PLATFORM_SOL_BPS must be a whole number from 0 to 5000. 1000 means 10% of the tax.";
  if ((config.platformBps || config.platformSolBps) && !walletOk(config.platformWallet)) return "Set PLATFORM_WALLET to the public address of an ordinary Solana wallet.";
  return null;
}
function walletOk(s: string) {
  try { return PublicKey.isOnCurve(new PublicKey(s).toBytes()); } catch { return false; }
}
