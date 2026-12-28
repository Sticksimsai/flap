# Flappy

A launchpad on Pump.fun where each coin's creator fee (its "tax") is split between burns, holder payouts, liquidity and vaults.
Its mascot is a flying piggy bank. It is a Solana take on the design of [Flap](https://flap.sh), written from scratch.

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

1. `openssl rand -hex 32` makes `MASTER_SEED`. Back it up offline. Whoever has it can spend every vault, and without it the vaults are lost.
2. Set `RPC_URL` to a paid RPC. Holder payouts need `getProgramAccounts` on Token-2022.
3. `npm run setup` prints the keeper wallet. Send it about 0.1 SOL and run it again. It prints `LOOKUP_TABLE`.
4. Set `SITE_URL` to the final domain. It goes into each coin's metadata and can't be changed for coins already launched.
5. Launch one small coin yourself, with every route on, and watch a receipt appear for each before letting anyone else in.

In production, launches stay off until `DATABASE_URL`, `RPC_URL` and `MASTER_SEED` are all set.

`render.yaml` sets up the web service and database. Run one instance; a database lock stops a second from paying out as well.

## Trust

Pump.fun enforces the split. The burn, holder, liquidity, giveaway, draw and time lock routes are wallets this server holds the keys to.
The docs page says so. Making them trustless needs a Solana program whose accounts own the vaults, which is not built.

## Layout

- `shared/routes.ts` tax split and vault templates
- `server/launch.ts` builds the launch, checks the lock on chain
- `server/keeper.ts` collects tax and runs the routes; `server/payouts.ts` is the maths
- `server/chain.ts` Pump.fun and PumpSwap calls
- `web/src` the site
