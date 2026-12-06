import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { storySupplies } from "../ui/story-supplies";
import { iconHtml } from "../ui/itemicon";
import { hud } from "../ui/hudport";
import { esc } from "./dialogue";

let raid = "", counts = new Map<string, number>();
export function updateStorySupplyNotices(baseline = false) {
  const id = G.save.activeRaid?.id ?? "";
  const fresh = baseline || id !== raid;
  const rows = storySupplies(G.save, localPlayer().pack);
  const next = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.quest.id}:${row.task.item}`;
    next.set(key, row.carried);
    const gained = row.carried - (counts.get(key) ?? row.carried);
    if (!fresh && gained > 0) hud.toast(`${iconHtml(row.task.item, 32)} <b>◆ ${esc(row.quest.title)}</b><br>${esc(row.task.noun)} +${gained} · Carried ${row.carried}/${row.task.n} · At home ${row.atHome}`, "note");
  }
  raid = id; counts = next;
}
