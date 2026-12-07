import { raidPreparationAdvice } from "./raid-advice";
const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const input = { reason: "bonked", carried: [], lost: [], calibers: ["ammo45"], loaded: 0 };
assert(raidPreparationAdvice({ ...input, cause: "sea" })?.includes("breath"), "Drowning must produce water-specific advice before generic equipment advice");
assert(raidPreparationAdvice({ ...input, lost: ["launch_engine"] })?.includes("heavy engine"), "Lost cargo should identify transport preparation");
assert(raidPreparationAdvice(input)?.includes("ammunition"), "An empty compatible ammunition reserve should produce ammunition advice");
assert(raidPreparationAdvice({ ...input, loaded: 2 })?.includes("medical"), "Remaining loaded rounds must not be mistaken for an empty weapon");
assert(raidPreparationAdvice({ ...input, reason: "hatch" }) === undefined, "Successful extraction must not receive a defeat diagnosis");
console.log("PASS raid preparation advice: water cargo ammunition loaded rounds medical and successful extraction");
