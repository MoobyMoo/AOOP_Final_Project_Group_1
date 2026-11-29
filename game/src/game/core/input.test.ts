// The action map and the stick maths (npm run test:input): defaults, the J fix, conflicts by scene, Swap, Reset,
// what gets saved, and the radial dead zone (no drift at rest, direction kept, full tilt reaches 1).
import { ACTIONS } from "./bindings-data";
import {
  actionsOf,
  binding,
  bindsTo,
  actionDef,
  conflictFor,
  isDefault,
  resetBinds,
  setBind,
  swapBind,
} from "./bindings";
import { prefs } from "./prefs";
import { padKind, radialStick, type Stick } from "./gamepad";

let failed = 0,
  passed = 0;
function ok(cond: unknown, what: string) {
  if (cond) passed++;
  else {
    failed++;
    console.log("FAIL", what);
  }
}
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;

// ---- defaults
const ids = ACTIONS.map((a) => a.id);
ok(new Set(ids).size === ids.length, "action ids are unique");
// Tab is the pack everywhere, as in Duckov (Moo, 2026-11-28); the vault's job log took J (Shoot's J is a raid key)
ok(binding("pack").key === "Tab" && actionDef("pack")?.ctx === "any", "Tab opens the pack in a raid and in the vault");
ok(actionsOf("Tab").length === 1, "Tab triggers one action");
ok(bindsTo("KeyJ", "jobs") && actionDef("jobs")?.ctx === "vault", "J opens the job log in the vault");
ok(conflictFor("jobs", "key", "KeyJ") === null, "Shoot's J (raid) and the job log's J (vault) never clash");
ok(
  binding("jobs").pad === "b8" && binding("pack").pad === "b8" && conflictFor("jobs", "pad", "b8") === null,
  "View opens Jobs in the vault and the Pack in a raid without a binding conflict",
);
// no two actions share a key or button in an overlapping scene by default
for (const a of ACTIONS) {
  for (const slot of ["key", "alt", "pad"] as const) {
    const code = binding(a.id)[slot];
    if (!code || code === "LS" || code === "RS") continue;
    const hit = conflictFor(a.id, slot, code);
    ok(!hit, `default ${a.id}.${slot} = ${code} is free (clashes with ${hit?.id})`);
  }
}

// ---- rebinding
const hit = conflictFor("reload", "key", "KeyQ");
ok(hit?.id === "heal" && hit.slot === "key", "Q on Reload conflicts with Heal");
ok(conflictFor("reload", "key", "KeyG") === null, "G is free");
setBind("reload", "key", "KeyG");
ok(binding("reload").key === "KeyG" && !isDefault("reload", "key"), "Reload is now G, marked as changed");
ok(JSON.stringify(prefs.keys.reload) === JSON.stringify(["KeyG", null]), "only the change is saved");
ok(actionsOf("KeyR").length === 0 && actionsOf("KeyG")[0] === "reload", "the reverse index follows");
swapBind("reload", "key", "KeyQ", hit!);
ok(
  binding("reload").key === "KeyQ" && binding("heal").key === "KeyG",
  "Swap: Reload takes Q, Heal takes Reload's old G",
);
setBind("melee", "alt", "KeyV");
ok(binding("melee").key === null && binding("melee").alt === "KeyV", "one action never holds a key twice");
setBind("menu", "key", "KeyP");
ok(binding("menu").key === "Escape", "Menu (Esc) is fixed");
resetBinds("keys");
ok(
  binding("reload").key === "KeyR" && binding("heal").key === "KeyQ" && binding("melee").key === "KeyV",
  "Reset to defaults",
);
ok(Object.keys(prefs.keys).length === 0, "a reset saves nothing");
// the pad has its own slot and its own conflicts
ok(conflictFor("reload", "pad", "b1")?.id === "dash", "B on Reload conflicts with Dash");
ok(conflictFor("swap", "pad", "b3") === null, "Y is Switch gun in a raid and Build in the vault: no clash");
setBind("reload", "pad", "b11");
ok(binding("reload").pad === "b11" && binding("reload").key === "KeyR", "a pad rebind leaves the keyboard alone");
resetBinds("pad");
ok(binding("reload").pad === "b2" && Object.keys(prefs.pad).length === 0, "Reset buttons");

// ---- sticks
const s: Stick = { x: 0, y: 0, m: 0 };
radialStick(0.1, -0.08, 0.15, s);
ok(s.x === 0 && s.y === 0 && s.m === 0, "inside the dead zone reads exactly zero (no drift)");
radialStick(0, -0.16, 0.15, s);
ok(s.m > 0 && s.m < 0.02 && s.y < 0, "just past the dead zone is a tiny tilt, not a jump");
radialStick(0.6, 0.8, 0.15, s);
ok(near(s.m, 1) && near(s.x, 0.6) && near(s.y, 0.8), "full tilt reaches 1 and keeps the direction");
radialStick(0.7, 0.7, 0.15, s);
ok(near(s.m, 1) && near(s.x / s.y, 1), "diagonals reach full too (radial, not per axis)");
let prev = -1,
  mono = true;
for (let r = 0; r <= 1; r += 0.05) {
  radialStick(r, 0, 0.15, s);
  if (s.m < prev) mono = false;
  prev = s.m;
}
ok(mono, "the response rises with tilt");
const DUALSENSE = "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)";
const XBOX = "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)";
ok(padKind(DUALSENSE) === "ps", "a DualSense gets PlayStation glyphs");
ok(padKind(XBOX) === "xbox", "an Xbox pad gets Xbox glyphs");
ok(padKind("Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)") === "ps", "a DualShock 4 too");

console.log(`${failed ? "FAIL" : "PASS"} input: ${passed} passed, ${failed} failed`);
if (failed) throw new Error(`${failed} input checks failed`);
