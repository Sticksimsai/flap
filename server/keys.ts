import { hkdfSync } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import { config } from "./config.js";
import type { RouteKind } from "../shared/routes.js";

/** Wallets are derived, never stored, so the database holds no keys. */
function derive(label: string): Keypair {
  if (!/^[0-9a-f]{64}$/i.test(config.masterSeed)) throw new Error("MASTER_SEED is not set");
  const seed = hkdfSync("sha256", Buffer.from(config.masterSeed, "hex"), "flappy/v1", label, 32);
  return Keypair.fromSeed(new Uint8Array(seed));
}
export const keeper = () => derive("keeper");
export const mintKey = (launchId: string) => derive(`mint/${launchId}`);
export const vaultKey = (mint: string, kind: RouteKind) => derive(`vault/${mint}/${kind}`);
