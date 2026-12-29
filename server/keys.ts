import { hkdfSync } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import { config } from "./config.js";
import type { RouteKind } from "../shared/routes.js";

/** Wallets are derived, never stored, so the database holds no keys. */
function derive(label: string): Keypair {
  if (config.masterSeed.length < 32) throw new Error("MASTER_SEED is not set");
  const seed = hkdfSync("sha256", config.masterSeed, "flappy/v1", label, 32);
  return Keypair.fromSeed(new Uint8Array(seed));
}
export const keeper = () => derive("keeper");
export const mintKey = (launchId: string) => derive(`mint/${launchId}`);
/** One wallet for the whole launchpad's season pot. */
export const seasonKey = () => derive("season");
/** Signs season sign-ins. Its own label, so it has nothing to do with any wallet. */
export const sessionSecret = () => Buffer.from(hkdfSync("sha256", config.masterSeed, "flappy/v1", "session", 32));
/** Where a route's share is paid. Season shares from every coin meet in one wallet. */
export const routeWallet = (mint: string, template: string | undefined) => (kind: RouteKind) =>
  (kind === "vault" && template === "season" ? seasonKey() : vaultKey(mint, kind)).publicKey.toBase58();
export const vaultKey = (mint: string, kind: RouteKind) => derive(`vault/${mint}/${kind}`);
