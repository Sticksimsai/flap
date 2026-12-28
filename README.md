# Flappy

A launchpad on Pump.fun where each coin's creator fee (its "tax") is split between burns, holder payouts, liquidity and vaults.
Its mascot is a flying piggy bank. It is a Solana fork of [Flap](https://flap.sh)'s design, written from scratch for Pump.fun. See `NOTICE`.

## How Flap maps to Pump.fun

| Flap (EVM) | Here |
| --- | --- |
| `taxRate` | `creator_fee_bps` on custom pairs. SOL and USDC pairs use Pump.fun's own schedule. One rate covers buys and sells. |
| `mktBps`, `deflationBps`, `dividendBps`, `lpBps` | Shareholders in the coin's fee sharing config, which can be set only once |
| `VaultFactoryBaseV2.vaultDataSchema()` | `TEMPLATES` in `shared/routes.ts`: each template lists its fields, and the form and checks follow |
| FreeCoin vault | Giveaway template |
| Dividend token | The pair token |
| Vault contract | A wallet per coin and route, run by the keeper. **This is custodial**, see below |

## Run it

    npm install
    npm run build
    SAMPLE_DATA=1 npm start      # http://localhost:3000 with made-up coins, no wallet needed
    npm test

## Go live

`render.yaml` makes the web service, the database and a random `MASTER_SEED`. Then open `/setup` on the site, which lists what is left:

1. In Render, copy `MASTER_SEED` and store it offline. Whoever has it can spend every vault, and without it the vaults are lost.
2. Add `RPC_URL` from a paid RPC. Holder payouts need `getProgramAccounts` on Token-2022.
3. Send the keeper wallet shown on `/setup` about 0.1 SOL. The server then makes its lookup table and rehearses a launch in Solana's simulator.
4. If you want your own domain, set `SITE_URL` before the first launch. It goes into each coin's metadata and can't be changed later.
5. Launch one small coin with every route on, and watch a receipt appear for each before letting anyone else in.

In production, launches stay off until `DATABASE_URL`, `RPC_URL` and `MASTER_SEED` are all set. Run one instance; a database lock stops a second from paying out as well.

## Addresses ending in flappy

Solana addresses have no lowercase L, so the ending is `fLappy` in any mix of capitals. `native/grind.c` finds them in the background and `server/vanity.ts` keeps 40 ready.
The finder only ever sees a public point, so neither it nor the database can sign for a mint. `VANITY_STOCK` and `VANITY_PERCENT` tune it.

## Trust

Pump.fun enforces the split. The burn, holder, liquidity, giveaway, draw and time lock routes are wallets this server holds the keys to.
The docs page says so. Making them trustless needs a Solana program whose accounts own the vaults, which is not built.

## Layout

- `shared/routes.ts` tax split and vault templates
- `server/launch.ts` builds the launch, checks the lock on chain
- `server/keeper.ts` collects tax and runs the routes; `server/payouts.ts` is the maths
- `server/setup.ts` first-run setup and the `/setup` checklist
- `server/chain.ts` Pump.fun and PumpSwap calls
- `web/src` the site
