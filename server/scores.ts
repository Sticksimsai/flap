/** The game's leaderboard. Every score is worked out here by replaying the run. */
import { randomInt, randomUUID } from "node:crypto";
import { q } from "./db.js";
import { Problem } from "./launch.js";
import { enter, walletOf } from "./season.js";
import { TICKS, initials, replay } from "../shared/game.js";

export async function startRun() {
  const id = randomUUID(), seed = randomInt(1, 2 ** 31 - 1);
  const [r] = await q("insert into plays(id,seed) values($1,$2) returning id", [id, seed]);
  if (!r) throw new Problem("Scores are off right now.", 503);
  if (randomInt(50) === 0) await q("delete from plays where started_at < now() - interval '1 day'");
  return { id, seed };
}
/** Best score for each set of initials, highest first. Ties go to whoever got there first. */
const top = (days: number | null) => q(
  `select name, score, coins, at from (select distinct on (name) name, score, coins, at from scores
   where $1::int is null or at > now() - make_interval(days => $1::int) order by name, score desc, at) b order by score desc, at limit 10`, [days]);
export const boards = async () => ({ today: await top(1), all: await top(null) });

export async function saveRun(body: any, ip = "") {
  const name = initials(body?.name);
  if (!name) throw new Problem("Use three letters or numbers. If you did, try different ones.");
  if (!/^[0-9a-f-]{36}$/.test(String(body?.id))) throw new Problem("That game has expired. Play again to set a score.");
  // Marked as used in the same step, so one run can only be saved once.
  const [run] = await q(`update plays set used=true where id=$1 and not used and started_at > now() - interval '3 hours'
    returning seed, extract(epoch from now() - started_at)::float8 took`, [body.id]);
  if (!run) throw new Problem("That game has expired. Play again to set a score.");
  const g = replay(Number(run.seed), body.flaps);
  if (!g || g.score < 1 || Number(run.took) < (g.t / TICKS) * 0.9) throw new Problem("That run didn't add up, so it wasn't saved.");
  await q("insert into scores(name,score,coins) values($1,$2,$3)", [name, g.score, g.coins]);
  // With a signed-in wallet the same run also counts for the season pot.
  const wallet = walletOf(body.token);
  const pot = wallet ? await enter(wallet, { name, score: g.score, coins: g.coins, seed: Number(run.seed), flaps: body.flaps, ip }) : null;
  const [{ ahead }] = await q("select count(*)::int ahead from (select name from scores where name<>$1 group by name having max(score) >= $2) b", [name, g.score]);
  return { name, score: g.score, rank: Number(ahead) + 1, pot, ...(await boards()) };
}
