// The cosmetic layer (UI v6 phase 3) and its save migration: the creator's tints on your bowler, shades and satchel
// (look.x.gear, saves up to v2) move onto the kit record (look.x.kit, v3) with their styles; nothing else in an old
// save changes; share codes from before still paste; the rig draws your bound piece in your kit's style, and found
// gear as itself. Run by npm run test:save (core/save.test.ts imports it).
import { SAVE_VERSION, load, migrate, save } from "../core/save";
import { DEFAULT_LOOK, decodeLook, encodeLook, lookExt } from "./look";
import { kitMesh, kitOf } from "./kit";

let checks = 0;
function assert(ok: boolean, message: string): asserts ok {
  checks++;
  if (!ok) throw new Error(message);
}
const equal = (a: unknown, b: unknown, message: string) => assert(JSON.stringify(a) === JSON.stringify(b), message);
type Raw = Record<string, unknown>;
// this file runs before core/save.test.ts sets up its own storage (imports load first): a store of its own
const data = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) },
});
const ext = (look: unknown) => (look as { x?: Raw }).x ?? {};

const GEAR = { head: "bowler", face: "shades", body: "suit", back: "satchel", ears: null };
const OLD_TINTS = {
  head: { main: "#112233", accent: "#445566" },
  face: { main: "#778899", accent: "#AABBCC" },
  back: { main: "#010203" },
  body: { main: "#999999" },
};
const v2 = {
  v: 2,
  createdAt: "2026-11-01T00:00:00.000Z", // fixed: the market's movers roll from it
  money: 77,
  raids: 3,
  lookDone: true,
  gear: GEAR,
  locker: ["hardhat#40"],
  look: { ...DEFAULT_LOOK, x: { jacket: "double", build: 0.25, gear: OLD_TINTS } },
};
const KIT_FROM_TINTS = {
  hat: { style: "bowler", main: "#112233", accent: "#445566" },
  glasses: { style: "shades", main: "#778899", accent: "#aabbcc" },
  bag: { style: "satchel", main: "#010203" },
};

{
  const m = migrate(structuredClone(v2));
  assert(SAVE_VERSION === 3 && m.v === 3, "the cosmetic layer is save version 3");
  equal(ext(m.look).kit, KIT_FROM_TINTS, "a v2 save's tints move onto the kit, each with its piece's style");
  assert(!("gear" in ext(m.look)), "the old tint record is gone once moved");
  assert(ext(m.look).jacket === "double" && ext(m.look).build === 0.25, "the rest of the creator's extras stay");
  assert(m.money === 77 && m.raids === 3 && m.lookDone === true, "money, raids and the creator flag stay");
  equal(m.gear, GEAR, "the worn slots stay: the bound kit keeps its slots and stats");
  assert(m.locker.includes("hardhat#40"), "the locker stays");
  // the look's migration touches nothing else: the same save without tints migrates to the same record
  const plain = migrate({ ...structuredClone(v2), look: { ...DEFAULT_LOOK, x: { jacket: "double", build: 0.25 } } });
  const strip = (s: ReturnType<typeof migrate>) => ({ ...s, look: null });
  const diff = Object.keys(strip(m)).filter(
    (k) => JSON.stringify(strip(m)[k as "v"]) !== JSON.stringify(strip(plain)[k as "v"]),
  );
  assert(!diff.length, `only the look changes between a save with tints and one without (also: ${diff.join(", ")})`);
  equal(migrate(structuredClone(m)), m, "migrating a v3 save again changes nothing");
}
{
  const v1 = migrate({ v: 1, money: 5, look: { ...DEFAULT_LOOK, x: { gear: { face: { accent: "#ff0000" } } } } });
  equal(ext(v1.look).kit, { glasses: { style: "shades", accent: "#ff0000" } }, "a v1 save's tint moves too");
  assert(v1.money === 5 && v1.v === 3, "a v1 save loads into v3 with its money");
  const none = migrate({ v: 2, money: 9, look: DEFAULT_LOOK });
  assert(ext(none.look).kit === undefined, "no tints, no kit record: the defaults are the brand Businessman");
  equal(kitOf(lookExt(none.look)).glasses, { style: "shades" }, "the default kit: classic shades");
  equal(kitOf(lookExt(none.look)).hat, { style: "bowler" }, "the default kit: the bowler");
  equal(kitOf(lookExt(none.look)).bag, { style: "satchel" }, "the default kit: the satchel");
}
{
  // v3 round trip through storage, and bad values clamp
  const m = migrate(null);
  (m.look as unknown as { x: Raw }).x = {
    kit: {
      glasses: { style: "halfrim", main: "#123456", accent: "#654321" },
      hat: { style: "none" },
      bag: { style: "none" },
    },
  };
  save(m);
  const back = load();
  equal(
    ext(back.look).kit,
    {
      hat: { style: "none" },
      glasses: { style: "halfrim", main: "#123456", accent: "#654321" },
      bag: { style: "none" },
    },
    "a v3 kit survives save and load",
  );
  const bad = migrate({ v: 3, look: { ...DEFAULT_LOOK, x: { kit: { glasses: { style: "monocle", main: "nope" } } } } });
  equal(ext(bad.look).kit, { glasses: { style: "shades" } }, "an unknown style or colour falls back safely");
  const future = migrate({ v: 4, money: 99 });
  assert(future.money === 0, "a save from a newer version still loads as a new save, not misread");
}
{
  // share codes: one copied before the cosmetic layer still pastes, and a new one round-trips
  const old = btoa(JSON.stringify({ ...DEFAULT_LOOK, x: { gear: { head: { main: "#222222" } } } }));
  equal(
    ext(decodeLook(old)).kit,
    { hat: { style: "bowler", main: "#222222" } },
    "an old share code's tint lands on the kit",
  );
  const look = {
    ...DEFAULT_LOOK,
    x: { kit: { glasses: { style: "wide", accent: "#00ff00" }, bag: { style: "none" } } },
  };
  equal(
    ext(decodeLook(encodeLook(look))).kit,
    { glasses: { style: "wide", accent: "#00ff00" }, bag: { style: "none" } },
    "a new share code keeps the kit",
  );
}
{
  // what the rig draws in a slot
  const kit = kitOf({ kit: { glasses: { style: "round" }, hat: { style: "none" } } });
  assert(kitMesh(kit, "face", "shades") === "c_round", "your shades draw as your kit's glasses");
  assert(kitMesh(kit, "head", "bowler") === null, "a hat set to None draws nothing");
  assert(kitMesh(kit, "back", "satchel") === "satchel", "the satchel draws as itself by default");
  assert(kitMesh(kit, "face", "aviators") === "aviators", "found glasses cover your kit while worn");
  assert(kitMesh(kitOf({}), "face", "shades") === "shades", "the default kit draws the classic shades");
  assert(kitMesh(null, "face", "shades") === "shades", "a rig with no kit (an enemy) draws the piece itself");
}
console.log(`Kit self-test: PASS (${checks} checks; v1 and v2 tints to the v3 kit, round trip, share codes, rig)`);
