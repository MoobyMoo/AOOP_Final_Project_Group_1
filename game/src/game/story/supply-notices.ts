import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { storySupplies } from "../ui/story-supplies";
import { iconHtml } from "../ui/itemicon";
import { hud } from "../ui/hudport";
import { esc } from "./dialogue";
import { GIVER } from "./guidance-data";
import { focusNearestExtraction } from "../ui/mapview";
import "./supply-notices.css";

let raid = "", counts = new Map<string, number>();
let readyCard: HTMLElement | null = null;
const announced = new Set<string>();
export function updateStorySupplyNotices(baseline = false) {
  const id = G.save.activeRaid?.id ?? "";
  const fresh = baseline || id !== raid;
  if (fresh) announced.clear();
  const rows = storySupplies(G.save, localPlayer().pack);
  const next = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.quest.id}:${row.task.item}`;
    next.set(key, row.carried);
    const gained = row.carried - (counts.get(key) ?? row.carried);
    if (!fresh && gained > 0) hud.toast(`${iconHtml(row.task.item, 32)} <b>◆ ${esc(row.quest.title)}</b><br>${esc(row.task.noun)} +${gained} · Carried ${row.carried}/${row.task.n} · At home ${row.atHome}<br>Deliver to ${GIVER[row.quest.giver]}${row.quest.turnIn === "raid" ? " in the field" : " at the vault"}.`, "note");
  }
  raid = id; counts = next;
  const ready = rows.find(row => row.carried > 0 && rows.filter(other => other.quest.id === row.quest.id)
    .every(other => other.carried + other.atHome >= other.task.n));
  const parent = document.querySelector(".ui-ref.h3");
  if (!ready || !parent || G.scene !== "raid") { readyCard?.remove(); return; }
  if (!announced.has(ready.quest.id)) {
    announced.add(ready.quest.id);
    if (!fresh) hud.banner("◆ Main story supplies secured", "Extract safely, then deliver at the vault.");
  }
  if (!readyCard?.isConnected) {
    readyCard = document.createElement("aside"); readyCard.className = "story-ready-cargo";
    readyCard.innerHTML = `<b>◆ Supplies secured</b><p>Extract safely to keep your main story supplies.</p><button class="v6-btn">Show extraction</button>`;
    readyCard.querySelector("button")!.onclick = () => { if (!focusNearestExtraction()) hud.toast("No usable extraction on this floor. Open the map to find a route to another floor."); };
    parent.appendChild(readyCard);
  }
}
