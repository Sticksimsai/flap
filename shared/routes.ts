/**
 * The tax model. A coin's tax is split across routes that add up to 100%.
 *
 * This is the Pump.fun version of Flap's mktBps / deflationBps / dividendBps / lpBps
 * split. On Pump.fun each route is one shareholder in the coin's fee sharing config,
 * which Pump.fun only lets you set once, so the split is fixed after launch.
 */
export type RouteKind = "burn" | "holders" | "liquidity" | "vault";

export type FieldType = "address" | "amount" | "tokens" | "duration" | "time" | "percent";
export type Field = {
  name: string;
  label: string;
  type: FieldType;
  help: string;
  min?: number;
  max?: number;
  initial?: string;
};
export type Params = Record<string, string>;

/**
 * A vault template describes its own form, the same idea as `vaultDataSchema()` in
 * Flap's VaultFactoryBaseV2: add a template here and the launch form, validation and
 * tax page pick it up with no other UI work.
 */
export type Template = {
  id: string;
  name: string;
  summary: string;
  detail: string;
  /** Rows are repeated (like `isArray` in Flap's schema). */
  repeats: boolean;
  /** Paid straight from Pump.fun to the listed wallets; no vault wallet involved. */
  direct: boolean;
  /** Holders press a button to receive. */
  claimable: boolean;
  fields: Field[];
};

export const TEMPLATES: Template[] = [
  {
    id: "season",
    name: "Season",
    summary: "Feeds one pot shared by the whole launchpad. The best pilots win it every few hours.",
    detail: "Every coin with this vault pays into the same pot. When a round ends, the 10 best scores in Fly the pig split it, but only wallets holding these coins can be paid. SOL pairs only.",
    repeats: false,
    direct: false,
    claimable: false,
    fields: [],
  },
  {
    id: "split",
    name: "Split",
    summary: "Shares the tax between several wallets.",
    detail: "Each wallet is written into the Pump.fun fee config, so Pump.fun pays them directly and nothing passes through a vault.",
    repeats: true,
    direct: true,
    claimable: false,
    fields: [
      { name: "wallet", label: "Wallet", type: "address", help: "Solana address" },
      { name: "share", label: "Share", type: "percent", help: "Share of this vault's cut", min: 0.01, max: 100 },
    ],
  },
  {
    id: "giveaway",
    name: "Giveaway",
    summary: "Holders claim a payout, one at a time, once each.",
    detail: "A port of the FreeCoin vault from Flap's public repo. Each wallet can claim once, with a wait between claims. Wallets are free to make on Solana, so this version also asks claimers to hold some of the coin.",
    repeats: false,
    direct: false,
    claimable: true,
    fields: [
      { name: "maxReward", label: "Most per claim", type: "amount", help: "In the coin's pair token", min: 0.000001, initial: "0.05" },
      { name: "cooldown", label: "Wait between claims", type: "duration", help: "Minutes, shared by everyone", min: 1, max: 10080, initial: "10" },
      { name: "minHold", label: "Must hold", type: "tokens", help: "Coins a wallet needs to claim", min: 1, max: 1e9, initial: "100000" },
    ],
  },
  {
    id: "draw",
    name: "Draw",
    summary: "One holder wins the whole vault each round.",
    detail: "Odds follow how much of the coin you hold. The winner comes from the hash of a Solana block that is chosen before it exists, and each receipt lists the block so anyone can check the result.",
    repeats: false,
    direct: false,
    claimable: false,
    fields: [
      { name: "every", label: "Round length", type: "duration", help: "Minutes", min: 10, max: 43200, initial: "1440" },
      { name: "minHold", label: "Must hold", type: "tokens", help: "Coins a wallet needs to enter", min: 1, max: 1e9, initial: "100000" },
    ],
  },
  {
    id: "timelock",
    name: "Time lock",
    summary: "Holds the tax until a date, then pays one wallet.",
    detail: "Nothing leaves before the date. After it, everything in the vault goes to the wallet, and later tax follows as it arrives.",
    repeats: false,
    direct: false,
    claimable: false,
    fields: [
      { name: "wallet", label: "Pays to", type: "address", help: "Solana address" },
      { name: "unlock", label: "Opens on", type: "time", help: "Your local time" },
    ],
  },
];
export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

export type Allocation = {
  /** Wallet the creator's own share goes to. */
  wallet: string;
  walletBps: number;
  burnBps: number;
  holdersBps: number;
  liquidityBps: number;
  vaultBps: number;
  /** Coins a wallet needs before it is paid from the holders route. */
  minHold: number;
  vault: { template: string; rows: Params[] } | null;
};

export type Shareholder = { address: string; bps: number; route: "wallet" | "platform" | RouteKind };

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddress = (s: unknown): s is string => typeof s === "string" && BASE58.test(s);

export const allocationTotal = (a: Allocation) =>
  a.walletBps + a.burnBps + a.holdersBps + a.liquidityBps + a.vaultBps;

/** Returns a problem a person can act on, or null. */
export function checkAllocation(a: Allocation, now = Date.now()): string | null {
  const parts = [a.walletBps, a.burnBps, a.holdersBps, a.liquidityBps, a.vaultBps];
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) return "Each share must be zero or more.";
  if (allocationTotal(a) !== 10_000) return "The shares must add up to 100%.";
  if (a.walletBps > 0 && !isAddress(a.wallet)) return "Add the wallet that receives the creator share.";
  if (a.holdersBps > 0 && !(a.minHold >= 1 && a.minHold <= 1e9)) return "Set how many coins a holder needs to be paid.";
  if (a.vaultBps > 0) {
    const t = a.vault && templateById(a.vault.template);
    if (!t || !a.vault) return "Pick a vault template, or set the vault share to 0%.";
    if (!a.vault.rows.length) return `Fill in the ${t.name} vault.`;
    if (!t.repeats && a.vault.rows.length !== 1) return `The ${t.name} vault takes one set of values.`;
    for (const row of a.vault.rows) {
      for (const f of t.fields) {
        const v = row[f.name];
        if (!v) return `${t.name} vault: fill in "${f.label}".`;
        if (f.type === "address") {
          if (!isAddress(v)) return `${t.name} vault: "${f.label}" is not a Solana address.`;
          continue;
        }
        const n = Number(v);
        if (!Number.isFinite(n)) return `${t.name} vault: "${f.label}" must be a number.`;
        if (f.min !== undefined && n < f.min) return `${t.name} vault: "${f.label}" must be at least ${f.min}.`;
        if (f.max !== undefined && n > f.max) return `${t.name} vault: "${f.label}" can be at most ${f.max}.`;
        if (f.type === "time" && n * 1000 < now) return `${t.name} vault: "${f.label}" must be in the future.`;
      }
    }
    if (t.id === "split") {
      const sum = a.vault.rows.reduce((s, r) => s + Math.round(Number(r.share) * 100), 0);
      if (sum !== 10_000) return "Split vault: the shares must add up to 100%.";
      if (new Set(a.vault.rows.map((r) => r.wallet)).size !== a.vault.rows.length) return "Split vault: a wallet is listed twice.";
    }
  }
  return null;
}

/** Splits `total` by weight in whole units, giving leftovers to the largest remainders. */
export function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (w * total) / sum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - out[i], i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left-- <= 0) break;
    out[i]++;
  }
  return out;
}

/**
 * The platform's share of a coin's tax, in the units Pump.fun wants.
 * Where the creator sets the rate, `tradeBps` is a cut of every trade: 50 (0.5%) out of a 5% tax is 10% of the tax.
 * On SOL and USDC pairs Pump.fun sets the rate and keeps changing it, so only a fixed share of the tax is possible.
 */
export type PlatformFee = { tradeBps: number; setRateShareBps: number };
export const platformShare = (taxBps: number | null, fee: PlatformFee) =>
  taxBps == null ? fee.setRateShareBps : fee.tradeBps ? Math.round((fee.tradeBps * 10_000) / taxBps) : 0;
/** The platform may never take more than half of a tax, so that is the lowest rate a creator can pick. */
export const lowestTax = (fee: PlatformFee) => Math.max(1, fee.tradeBps * 2);

/**
 * Turns an allocation into the shareholder list written on chain.
 * Pump.fun's rules: 1 to 10 entries, no duplicates, none at zero, total 10,000.
 */
export function toShareholders(
  a: Allocation,
  vaultWallet: (kind: RouteKind) => string,
  platform?: { wallet: string; bps: number },
): Shareholder[] {
  const raw: { address: string; w: number; route: Shareholder["route"] }[] = [];
  if (a.walletBps) raw.push({ address: a.wallet, w: a.walletBps, route: "wallet" });
  if (a.burnBps) raw.push({ address: vaultWallet("burn"), w: a.burnBps, route: "burn" });
  if (a.holdersBps) raw.push({ address: vaultWallet("holders"), w: a.holdersBps, route: "holders" });
  if (a.liquidityBps) raw.push({ address: vaultWallet("liquidity"), w: a.liquidityBps, route: "liquidity" });
  if (a.vaultBps && a.vault) {
    if (a.vault.template === "split") {
      for (const r of a.vault.rows) raw.push({ address: r.wallet, w: (a.vaultBps * Number(r.share)) / 100, route: "vault" });
    } else raw.push({ address: vaultWallet("vault"), w: a.vaultBps, route: "vault" });
  }
  const fee = platform && platform.bps > 0 ? platform : null;
  const merged = new Map<string, { address: string; w: number; route: Shareholder["route"] }>();
  for (const r of raw) {
    const m = merged.get(r.address);
    if (m) m.w += r.w;
    else merged.set(r.address, { ...r });
  }
  const rows = [...merged.values()];
  const bps = apportion(10_000 - (fee?.bps ?? 0), rows.map((r) => r.w));
  const out: Shareholder[] = rows.map((r, i) => ({ address: r.address, route: r.route, bps: bps[i] }));
  if (fee) {
    const same = out.find((o) => o.address === fee.wallet);
    if (same) same.bps += fee.bps;
    else out.push({ address: fee.wallet, bps: fee.bps, route: "platform" });
  }
  if (out.some((o) => o.bps < 1)) throw new Error("One of the shares is too small. Give each at least 0.01% of the tax.");
  if (out.length > 10) throw new Error("Pump.fun allows 10 recipients for a coin. Remove some wallets from the split.");
  return out;
}
