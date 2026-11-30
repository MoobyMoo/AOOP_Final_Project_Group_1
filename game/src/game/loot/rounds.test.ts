// Rounds are items (loot/rounds.ts, loot/rounds-home.ts): the home count becomes stash stacks with every round kept, a
// reload consumes pack units into the gun, unloading returns exactly that many, and every raid settles balanced.
export {};
// the save writes to a localStorage that only lives for this test
class MemoryStorage extends Map<string, string> {
  getItem = (key: string) => this.get(key) ?? null;
  setItem = (key: string, value: string) => void this.set(key, value);
}
const data = new MemoryStorage();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: data });
const { migrate, commitSave, load } = await import("../core/save");
const { beginRaid, checkpointRaid, settleRaid } = await import("../core/settlement");
const { G } = await import("../core/state");
const { localPlayer } = await import("../core/players");
const { own } = await import("./instances");
const { countItems } = await import("./stacks");
const { drawRounds, returnRounds, roundsIn } = await import("./rounds");
const { stashRounds } = await import("./rounds-home");

let checks = 0;
const ok = (cond: unknown, what: string) => {
  checks++;
  if (!cond) throw new Error(what);
};
// ---- home: a loose count becomes stash stacks, every round kept, none over a stack's cap
{
  const save = migrate(null);
  save.ammo.ammo45 = 85;
  save.ammo.ammo_shell = 7;
  stashRounds(save);
  ok(save.ammo.ammo45 === 0 && save.ammo.ammo_shell === 0, "the loose count is emptied");
  ok(countItems(save.reserved, "ammo45") === 85 && countItems(save.reserved, "ammo_shell") === 7, "every round kept");
  ok(roundsIn(save.reserved).ammo45 === 85, "roundsIn counts stack quantities");
  ok(
    save.reserved.filter((i) => i.startsWith("ammo45")).every((i) => Number(/~(\d+)/.exec(i)?.[1] ?? 8) <= 40),
    "no stack over its cap",
  );
}
// ---- an old save loads with its pouch rounds in the stash
{
  const old = migrate(null);
  old.ammo.ammo_rifle = 30;
  data.set("bv_g1", JSON.stringify(old));
  const loaded = load();
  ok(loaded.ammo.ammo_rifle === 0 && countItems(loaded.reserved, "ammo_rifle") === 30, "migration keeps the rounds");
}
// ---- a raid: reload draws from the pack, firing spends, unloading returns exactly n, the ledger balances
{
  const save = commitSave(migrate(null));
  const atHome = countItems(save.reserved, "ammo45"); // a new save's starting rounds, already stash stacks
  const stack = own("ammo45~16");
  G.scene = "raid";
  G.save = beginRaid(save, "rounds-raid", [stack], save.gear);
  const me = localPlayer();
  me.pack = [stack];
  me.loaded = [0, 0];
  const took = drawRounds(me, "ammo45", 8);
  me.loaded[0] = took;
  ok(took === 8 && countItems(me.pack, "ammo45") === 8, "a reload empties that many rounds from the pack stack");
  const checkpoint = () =>
    (G.save = checkpointRaid(G.save, {
      pack: [...me.pack],
      gear: G.save.activeRaid!.gear,
      world: [],
      consumed: [...G.save.activeRaid!.consumed],
      ammo: { ...G.save.activeRaid!.ammo, ammo45: me.loaded[0] },
      x: 0,
      z: 0,
      elapsed: 1,
    }));
  checkpoint();
  me.loaded[0] -= 3; // three shots
  checkpoint();
  const back = returnRounds(me, "ammo45", me.loaded[0]);
  me.loaded[0] = 0;
  ok(back === 5 && countItems(me.pack, "ammo45") === 13, "unloading returns exactly the rounds in the gun");
  checkpoint();
  ok(drawRounds(me, "ammo45", 20) === 13 && me.pack.length === 0, "the last round leaves no stack behind");
  me.loaded[0] = 13;
  checkpoint();
  const settled = settleRaid(G.save, "bonked", 0);
  const record = settled.settlements!.at(-1)!;
  ok(record.rounds.spent.ammo45 === 3, `three rounds spent, not ${record.rounds.spent.ammo45}`);
  const home = commitSave(settled);
  ok(
    home.ammo.ammo45 === 0 && countItems(home.reserved, "ammo45") === atHome + 13,
    "the gun's rounds come home as stash stacks",
  );
}
console.log(`Rounds self-test: PASS (${checks} checks)`);
