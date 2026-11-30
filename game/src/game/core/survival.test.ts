import { migrate } from "./save";
import {
  freshSurvival,
  sanitizeSurvival,
  tickSurvival,
  recoverSurvival,
  restoreSurvival,
  survivalEffects,
  restorePreview,
  survivalWarning,
  survivalDamage,
} from "./survival";
import { own } from "../loot/instances";
import { countItems } from "../loot/stacks";
import { completeUse, usefulConsumable, preparationFood, foodForDeficit, useResultText } from "./consumables";
import { FOODS } from "./survival-data";

let checks = 0;
function check(ok: boolean, message: string) {
  checks++;
  if (!ok) throw new Error(message);
}
function near(actual: number, expected: number, message: string) {
  check(Math.abs(actual - expected) < 1e-7, `${message}: ${actual} != ${expected}`);
}
const player = freshSurvival();
tickSurvival(player, 60, true);
near(player.energy, 97.5, "corrected energy drain per minute");
near(player.water, 97, "corrected water drain per minute");
const other = freshSurvival();
check(other.energy === 100 && other.water === 100, "independent player state");
tickSurvival(other, 600, false);
check(other.energy === 100 && other.water === 100, "no home drain");
const frames = freshSurvival();
for (let frame = 0; frame < 3600; frame++) tickSurvival(frames, 1 / 60, true);
near(frames.energy, player.energy, "frame partition conserves scaled ticks");
near(frames.water, player.water, "frame partition conserves water ticks");
const partial = freshSurvival();
tickSurvival(partial, 0.6, true);
const reloaded = sanitizeSurvival(JSON.parse(JSON.stringify(partial)));
tickSurvival(reloaded, 0.4, true);
near(reloaded.energy, 100 - 2.5 / 60, "remainder persists over reload");
partial.energy = 12;
partial.water = 68;
recoverSurvival(partial);
// Moo, 2026-11-28: "their energy and water should be filled when they are in the bunker" (reverses the 11-16 50% floor)
check(partial.energy === 100 && partial.water === 100, "home fills energy and water");
recoverSurvival(partial);
check(partial.energy === 100 && partial.water === 100, "a second arrival changes nothing");
const hungry = freshSurvival();
hungry.energy = 0;
hungry.water = 0;
check(survivalEffects(hungry).recovery === 0.5, "thirst applies strongest recovery penalty");
check(survivalEffects(hungry).movement === 0.9, "thirst slows movement ten percent");
hungry.water = 50;
check(survivalEffects(hungry).recovery === 0.75, "early hunger recovery penalty");
check(tickSurvival(hungry, 30, true) === 0, "starvation grace");
check(survivalEffects(hungry).recovery === 0.5, "sustained hunger recovery penalty");
check(tickSurvival(hungry, 30, true) === 0, "no damage through 60 seconds");
check(tickSurvival(hungry, 8, true) === 2, "one damage per four seconds after grace");
const restored = restoreSurvival(hungry, "banana");
check(restored.energy === 20 && hungry.energy === 20, "food restores energy");
check(hungry.zeroSeconds === 0, "food clears starvation timer");
hungry.energy = 95;
hungry.water = 90;
const preview = restorePreview(hungry, "smoothie");
check(preview.energy === 5 && preview.water === 10, "capped restoration is honest");
check(preview.wastedEnergy === 15 && preview.wastedWater === 25, "waste is explicit");
restoreSurvival(hungry, "smoothie");
check(hungry.energy === 100 && hungry.water === 100, "restoration clamps to max");
check(restorePreview(hungry, "old_gear").energy === 0, "nonfood restores nothing");
hungry.energy = 25;
check(survivalWarning(hungry) === "Energy low", "warning at 25 percent");
check(survivalWarning(hungry) === null, "warning does not repeat");
const warningReload = sanitizeSurvival(JSON.parse(JSON.stringify(hungry)));
check(survivalWarning(warningReload) === null, "warning survives reload");
restoreSurvival(hungry, "banana");
hungry.energy = 25;
check(survivalWarning(hungry) === "Energy low", "a new depletion episode warns once");
const legacy = migrate({ v: 1, raids: 4 });
check(legacy.survival.energy === 100 && legacy.survival.water === 100, "old saves start full");
const saved = migrate({ ...legacy, survival: { ...hungry, water: 23, tickRemainder: 0.75 } });
check(saved.survival.water === 23 && saved.survival.tickRemainder === 0.75, "meters persist");
const invalid = sanitizeSurvival({ energy: NaN, water: -3, tickRemainder: Infinity });
check(invalid.energy === 100 && invalid.water === 100 && invalid.tickRemainder === 0, "bad save sanitized");
console.log(`Survival self-test: PASS (${checks} checks)`);
check(survivalDamage(1, 5, true, 9) === 0, "tutorial starvation cannot kill");
check(survivalDamage(2, 5, false, 1) === 1, "first two raids protect the last HP");
check(survivalDamage(2, 5, false, 2) === 2, "later starvation can kill");
const supplies = [own("banana~3")];
const diner = freshSurvival();
diner.energy = 70;
check(usefulConsumable("banana", diner, 100, 100), "food useful at full health");
const eaten = completeUse(supplies, supplies[0], diner, 100, 100, 1);
check(!!eaten && eaten.hp === 100, "eating at full health succeeds");
check(countItems(supplies, "banana") === 2 && diner.energy === 90, "one food unit consumed");
check(completeUse([], own("banana"), diner, 100, 100, 1) === null, "vanished food grants no restoration");
check(diner.energy === 90, "missing food cannot restore meters");
check(!usefulConsumable("banana", freshSurvival(), 100, 100), "full meters cannot waste an item");
const medical = [own("smoothie")];
const healed = completeUse(medical, medical[0], diner, 95, 100, 1.5);
check(healed?.healed === 5 && healed.wastedHeal === 55, "heal preview respects gear modifier and cap");
// Moo, 2026-11-28: eating showed numbers like "+12.659999999999997 energy"; the meters drain continuously, so what a
// bite restores is fractional. The text shows whole numbers and only what changed
const peckish = freshSurvival();
peckish.energy = 87.34;
peckish.water = 99.71;
const snack = [own("banana")];
const bite = completeUse(snack, snack[0], peckish, 100, 100, 1)!;
const said = useResultText(bite);
check(!/\d\.\d/.test(said), `use text has no decimals: ${said}`);
check(said === "+13 energy", `use text shows only what changed: ${said}`);
check(useResultText({ healed: 20, energy: 0, water: 0.2 }) === "+20 HP", "a sliver of water stays quiet");
console.log(`Survival integration self-test: PASS (${checks} checks)`);
check(preparationFood(freshSurvival()) === null, "bots do not prepare when full");
const bot = freshSurvival();
bot.water = 70;
check(preparationFood(bot) === "coconut", "bots prepare water below 75 at home");
check(foodForDeficit(["banana", "smoothie"], bot) === "smoothie", "bots choose food matching the deficit");
check(foodForDeficit(["coconut"], bot, true) === undefined, "bots do not interrupt raids for mild thirst");
bot.energy = 20;
check(foodForDeficit(["banana"], bot, true) === "banana", "bots eat during raids when low");
for (const [type, food] of Object.entries(FOODS)) {
  const state = freshSurvival();
  state.energy = 0;
  state.water = 0;
  restoreSurvival(state, type);
  check(state.energy === food.energy && state.water === food.water, `${type} matches its data`);
}
console.log(`Survival policy self-test: PASS (${checks} checks)`);
