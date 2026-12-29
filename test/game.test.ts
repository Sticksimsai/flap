import test, { before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initials, newGame, replay, step } from "../shared/game";
process.env.PGLITE_DIR = join(mkdtempSync(join(tmpdir(), "pig-")), "db");

/** A simple pilot: flap whenever the pig drops below the middle of the next gate. */
function pilot(seed: number, stopAt: number) {
  const g = newGame(seed), flaps: number[] = []; let last = 0;
  while (!g.dead) {
    const next = g.gates.find((p) => p.x + 16 > g.far + 30), aim = next ? next.top + next.gap * 0.62 : 70;
    const flap = g.score < stopAt && g.y + 13 > aim && g.vy > -0.6;
    step(g, flap);
    if (flap) { flaps.push(g.t - last); last = g.t; }
  }
  return { g, flaps };
}
let S: typeof import("../server/scores"), db: typeof import("../server/db");
before(async () => { db = await import("../server/db"); await db.openDb(); S = await import("../server/scores"); });

test("a replay lands on exactly the same score, and the course can be flown", () => {
  const got: number[] = [];
  for (let s = 1; s <= 60; s++) {
    const { g, flaps } = pilot(s * 7919, 60), r = replay(s * 7919, flaps)!;
    assert.equal(r.score, g.score); assert.equal(r.t, g.t); got.push(g.score);
  }
  got.sort((a, b) => a - b);
  assert.ok(got[30] >= 25, `middle pilot score ${got[30]}`);
});
test("made-up flaps are refused", () => {
  for (const bad of [null, [], ["1"], [0], [-3], [1.5], Array(20_000).fill(1), [5, 100_000]]) assert.equal(replay(5, bad), null);
});
test("a run saves once, only after enough time has passed, and only under clean initials", async () => {
  const run = await S.startRun(), { g, flaps } = pilot(run.seed, 12);
  assert.ok(g.score > 0);
  await assert.rejects(S.saveRun({ id: run.id, name: "!!", flaps }), /three letters/);
  await assert.rejects(S.saveRun({ id: run.id, name: "PIG", flaps }), /add up/, "too fast to be real");
  const again = await S.startRun(), two = pilot(again.seed, 12);
  await db.q("update plays set started_at = now() - interval '10 minutes' where id=$1", [again.id]);
  const r = await S.saveRun({ id: again.id, name: "pig", flaps: two.flaps, score: 9999 });
  assert.equal(r.score, two.g.score); assert.equal(r.rank, 1); assert.equal(r.today[0].name, "PIG");
  await assert.rejects(S.saveRun({ id: again.id, name: "PIG", flaps: two.flaps }), /expired/);
  assert.equal(initials("KKK"), null);
});
