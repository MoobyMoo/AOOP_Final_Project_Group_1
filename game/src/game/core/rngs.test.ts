// The randomness boundary (npm run test:rng): cosmetic draws never move the seeded stream the simulation uses.
import { G } from "./state";
import { cosmeticRandom } from "./rngs";
import { simRandom } from "./state";
import { mulberry32 } from "../loot/tables";

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAIL ${what}`);
  console.log(`PASS ${what}`);
}
function simDraws(cosmeticBetween: number) {
  G.rng = mulberry32(12345);
  const out: number[] = [];
  for (let i = 0; i < 50; i++) {
    for (let k = 0; k < cosmeticBetween; k++) cosmeticRandom();
    out.push(simRandom());
  }
  return out.join(",");
}
const plain = simDraws(0);
check(simDraws(3) === plain, "three cosmetic draws between sim draws leave the sim sequence alone");
check(simDraws(17) === plain, "seventeen do too");
G.rng = mulberry32(12345);
check(String(simRandom()) === plain.split(",")[0], "simRandom is the raid's seeded stream");
