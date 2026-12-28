import { getWallets } from "@wallet-standard/app";
import { useSyncExternalStore } from "react";

const CHAIN = "solana:mainnet";
const api = getWallets();
type State = { wallets: readonly any[]; wallet: any | null; account: any | null };
let state: State = { wallets: usable(), wallet: null, account: null };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
function usable() {
  return api.get().filter((w: any) => w.chains.some((c: string) => c.startsWith("solana:")) && w.features["standard:connect"] && w.features["solana:signTransaction"]);
}
api.on("register", () => { set({ wallets: usable() }); void resume(); });
api.on("unregister", () => set({ wallets: usable() }));

const remember = (name: string | null) => { try { name ? localStorage.setItem("flappy:wallet", name) : localStorage.removeItem("flappy:wallet"); } catch { /* private window */ } };
let off: (() => void) | undefined;
export async function connect(w: any, silent = false) {
  const { accounts } = await w.features["standard:connect"].connect(silent ? { silent: true } : undefined);
  if (!accounts[0]) return;
  off?.();
  off = w.features["standard:events"]?.on("change", ({ accounts: a }: any) => { if (a) set(a[0] ? { account: a[0] } : { account: null, wallet: null }); });
  remember(w.name);
  set({ wallet: w, account: accounts[0] });
}
export async function disconnect() {
  remember(null); off?.();
  await state.wallet?.features["standard:disconnect"]?.disconnect().catch(() => {});
  set({ wallet: null, account: null });
}
async function resume() {
  if (state.account) return;
  let name: string | null = null;
  try { name = localStorage.getItem("flappy:wallet"); } catch { /* private window */ }
  const w = state.wallets.find((x) => x.name === name);
  if (w) await connect(w, true).catch(() => {});
}
void resume();
export const useWallet = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state);

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const b64 = (u: Uint8Array) => { let s = ""; for (const x of u) s += String.fromCharCode(x); return btoa(s); };
const need = () => { if (!state.account) throw new Error("Connect a wallet first."); return state; };
export async function signAll(txs: string[]): Promise<string[]> {
  const { wallet, account } = need();
  const out = await wallet.features["solana:signTransaction"].signTransaction(...txs.map((t) => ({ account, chain: CHAIN, transaction: bytes(t) })));
  return out.map((o: any) => b64(o.signedTransaction));
}
export async function signAndSend(tx: string): Promise<string> {
  const { wallet, account } = need();
  const f = wallet.features["solana:signAndSendTransaction"];
  if (!f) throw new Error(`${wallet.name} can't send from this site. Try another wallet.`);
  const [o] = await f.signAndSendTransaction({ account, chain: CHAIN, transaction: bytes(tx) });
  return base58(o.signature);
}
export async function signMessage(text: string): Promise<string> {
  const { wallet, account } = need();
  const f = wallet.features["solana:signMessage"];
  if (!f) throw new Error(`${wallet.name} can't sign messages. Try another wallet.`);
  const [o] = await f.signMessage({ account, message: new TextEncoder().encode(text) });
  return base58(o.signature);
}
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(u: Uint8Array) {
  let n = 0n, s = "";
  for (const x of u) n = n * 256n + BigInt(x);
  while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const x of u) { if (x) break; s = "1" + s; }
  return s;
}
