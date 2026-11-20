// The test bot in the vault: sell at the stall, buy the cheapest upgrade at the bench, then the ladder
// (code-health D, split from core/bot.ts).
import type { BotInput } from "../contracts";
import { PRICES } from "../loot/tables";
import { BotObservation, BotState, setGoal } from "./bot-state";
import { walk } from "./bot-nav";

export function bunker(b: BotState, v: BotObservation, input: BotInput) {
  if (v.homePanelOpen) {
    input.ui = "leave";
    return;
  }
  if (v.homePanelOpen !== undefined) {
    if (!b.soldHome) {
      b.soldHome = true;
      input.interact = true;
      return;
    }
    if (!b.boughtHome) {
      const upgrade = (Object.keys(b.levels) as (keyof typeof b.levels)[])
        .map((id) => ({ id, price: PRICES.upgrades[id][b.levels[id]] }))
        .filter((candidate) => candidate.price !== undefined && candidate.price <= v.money)
        .sort((left, right) => left.price - right.price)[0];
      b.boughtHome = true;
      if (upgrade) {
        input.buy = upgrade.id;
        return;
      }
    }
    input.ui = "start";
    return;
  }
  if (!b.soldHome && v.player.packValue > 0) {
    const station = v.stations.find((candidate) => candidate.id === "sell");
    if (station && b.now - b.homeWait < 8) {
      setGoal(b, { ...station, kind: "station" }, v.player);
      walk(b, v, input);
      return;
    }
  }
  b.soldHome = true;
  if (!b.boughtHome) {
    const upgrades = (Object.keys(PRICES.upgrades) as (keyof typeof b.levels)[])
      .map((id) => ({ id, price: PRICES.upgrades[id][b.levels[id]] }))
      .filter((upgrade) => upgrade.price !== undefined && upgrade.price <= v.money)
      .sort((left, right) => left.price - right.price || left.id.localeCompare(right.id));
    const upgrade = upgrades[0];
    const station = v.stations.find((candidate) => candidate.id === "bench");
    if (upgrade && station && (b.blocked.get(`station:${station.id}`) ?? 0) <= b.now) {
      setGoal(b, { ...station, kind: "station" }, v.player);
      walk(b, v, input);
      if (input.interact) {
        input.buy = upgrade.id;
        b.boughtHome = true;
      }
      return;
    }
    b.boughtHome = true;
  }
  const ladder = v.stations.find((station) => station.id === "ladder");
  if (ladder) {
    setGoal(b, { ...ladder, kind: "station" }, v.player);
    walk(b, v, input);
  }
}
