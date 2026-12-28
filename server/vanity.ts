/**
 * Coin addresses that end in "flappy".
 *
 * Solana addresses have no lowercase "l", so the ending always has a capital L, and any
 * mix of capitals counts. That is about one address in 1.2 billion, so they are found
 * ahead of time and kept ready.
 *
 * How it stays safe: the server holds one secret number s and publishes nothing but the
 * point s*G. The finder searches s*G + n*G and only learns n. The mint key is s + n (or
 * its negative), worked out here when it is needed. Neither the finder nor the database
 * can sign for a mint.
 */
import { createHash, hkdfSync, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";
import { config } from "./config.js";
import { q } from "./db.js";

export const ENDING = "fLappy";
const FINDER = resolve("native/grind");
const L = ed25519.CURVE.n, G = ed25519.ExtendedPoint.BASE;
const mod = (a: bigint) => ((a % L) + L) % L;
const le = (b: Uint8Array) => BigInt("0x" + (Buffer.from(b).reverse().toString("hex") || "0"));
const bytes = (n: bigint) => new Uint8Array(Buffer.from(n.toString(16).padStart(64, "0"), "hex").reverse());
const hex = (n: bigint) => Buffer.from(bytes(n)).toString("hex");
const base = () => mod(le(new Uint8Array(hkdfSync("sha512", config.masterSeed, "flappy/v1", "mint-base", 64))));
export const endsRight = (address: string) => address.toLowerCase().endsWith(ENDING.toLowerCase());

export type MintSigner = { publicKey: PublicKey; sign: (msg: Uint8Array) => Uint8Array };
/** Standard ed25519, starting from the secret number instead of a seed. Checked against another library before use. */
export function signerFor(offset: string): MintSigner {
  const a = mod(base() * (offset.startsWith("-") ? -1n : 1n) + BigInt(offset)), A = G.multiply(a).toRawBytes();
  return {
    publicKey: new PublicKey(A),
    sign(msg) {
      const h = (...p: Uint8Array[]) => mod(le(createHash("sha512").update(Buffer.concat(p)).digest()));
      const prefix = new Uint8Array(hkdfSync("sha256", config.masterSeed, "flappy/v1", `mint-nonce/${offset}`, 32));
      const r = h(prefix, msg), R = G.multiply(r).toRawBytes(), s = mod(r + h(R, A, msg) * a);
      const sig = new Uint8Array([...R, ...bytes(s)]);
      if (!nacl.sign.detached.verify(msg, sig, A)) throw new Error("mint signature check failed");
      return sig;
    },
  };
}

/** Prefers the ending that reads best: fewest stray capitals. */
const looks = (address: string) => [...address.slice(-6)].filter((c) => /[A-Z]/.test(c)).length;
export const stock = async () => Number((await q("select count(*)::int n from mints where used_by is null"))[0]?.n ?? 0);
/** Claims the nicest one that is ready, or null when there are none. */
export async function takeMint(launchId: string): Promise<string | null> {
  const [m] = await q(`update mints set used_by=$1, used_at=now() where address=(select address from mints where used_by is null order by looks, found_at for update skip locked limit 1) returning address`, [launchId]);
  return m?.address ?? null;
}
export async function mintSigner(address: string): Promise<MintSigner | null> {
  const [m] = await q("select n from mints where address=$1", [address]);
  if (!m) return null;
  const s = signerFor(m.n);
  if (s.publicKey.toBase58() !== address) throw new Error("This address belongs to a different MASTER_SEED");
  return s;
}

let child: ReturnType<typeof spawn> | null = null;
export const finderReady = () => existsSync(FINDER);
/** Tops the stock up in the background, at the lowest priority so the site never waits for it. */
export async function keepStocked(target = config.vanityStock) {
  if (child || !finderReady() || target <= 0) return;
  const need = target - (await stock());
  if (need <= 0) return;
  const start = mod(le(randomBytes(32)) & ((1n << 200n) - 1n)), P = G.multiply(mod(base() + start)).toAffine();
  const c = spawn("nice", ["-n", "19", FINDER, hex(P.x), hex(P.y), ENDING, String(need), String(config.vanityPercent)], { stdio: ["ignore", "pipe", "ignore"] });
  child = c;
  const done = () => { if (child === c) child = null; };
  c.on("exit", done); c.on("error", done);
  let rest = "";
  c.stdout!.on("data", (d) => {
    const lines = (rest + d).split("\n"); rest = lines.pop()!;
    for (const l of lines) {
      const at = mod(start + BigInt(l));
      // The finder can't tell a point from its mirror, so try both.
      for (const offset of [String(at), `-${at}`]) {
        const address = signerFor(offset).publicKey.toBase58();
        if (endsRight(address)) void q("insert into mints(address,n,looks) values($1,$2,$3) on conflict do nothing", [address, offset, looks(address)]).catch(() => {});
      }
    }
  });
}
export const stopFinder = () => { child?.kill(); child = null; };
