// The vault's stations (code-health D, split from home/bunker.ts): which panel each station opens (open), and which
// station takes a panel button's action (act). Each station's own panel and actions are its station-*.ts module;
// home/bunker.ts binds these two to home/vault-port.ts at boot.
import { G } from "../core/state";
import { itemCellHtml } from "../ui/itemicon";
import { itemDef } from "../loot/items";
import { has, stashCapacity, stashUsed, type FacilityId } from "./facilities";
import { marketPanelHtml, shelfPanelHtml } from "./vaultpanels";
import { head } from "./plate";
import { destinationsHtml } from "./dispatch";
import { openNpc, questAct, queueStory, showHeadline } from "../story/vault";
import { linePanelHtml } from "./econ-line";
import { isLine } from "./factory";
import { tutorialAct } from "../story/tutorial";
import { panelReady, playPanel } from "../story/plants";
import { Station, room, camShot } from "./bunker-state";
import { sync } from "./vault-room";
import { closePanel, drawHud, money, openBuildMode, openStash, showPanel, openPets } from "./vault-panel";
import { foodAction, shopAct } from "./station-shop";
import { benchAct, benchHtml } from "./station-bench";
import { fenceAct, sellHtml } from "./station-fence";
import { craftAct, craftHtml, payLevel, pinAct } from "./station-craft";
import { launchAct } from "./vault-launch";
import { crewHtml } from "../net/coop-ui";
import { talkStance } from "./vault-walk";
import { talkShot } from "./talk-shot";
// the trophy says what it is on hover: it looks like a pack cell, and a cell that answers nothing reads as broken
const cell = (i: string) =>
  itemCellHtml(i, { corner: String(itemDef(i).value), title: `${itemDef(i).name}: a trophy you brought home` });
export function open(s: Station) {
  const sv = G.save,
    npc = s.npc ?? (s.id === "barney" ? "barney" : null);
  if (npc) talkShot(npc);
  if (npc) talkStance(npc); // face whoever you talk to, a step back if you stand in them (home/vault-walk.ts)
  if (s.id === "deploy") return showPanel(destinationsHtml(sv, crewHtml()), "dest");
  if (s.id === "blueprints") return openBuildMode();
  if (s.id === "locker") return openStash();
  if (s.id === "trophies")
    return showPanel(`${head("Trophy wall", `${sv.raids} raids`)}${sv.trophies.length ? `<div class="grid">${sv.trophies.map(cell).join("")}</div>` : `<p class="dim">Nothing yet. Bring home something legendary.</p>`}
    <div class="stats" style="margin-top:12px"><div class="stat"><b>${sv.stats.extracts}</b><span>made it home</span></div><div class="stat"><b>${sv.stats.bonkOuts}</b><span>bonked</span></div><div class="stat"><b>🍌 ${sv.stats.best}</b><span>best haul</span></div></div>`);
  if (s.id === "talk" && s.npc) return openNpc(s.npc); // a free-standing NPC (story/vault.ts)
  if (s.id === "radio") return openNpc("radio");
  if (s.id === "barney" && panelReady()) {
    closePanel();
    playPanel(camShot, (lines) => {
      sync();
      money();
      drawHud();
      openNpc("barney", lines);
      queueStory(() => showHeadline());
    });
    return;
  } // Follow the Crate's last step
  if (s.id === "barney") return openNpc("barney"); // Uncle Barney's armchair corner
  if (s.id === "look") return; // a hover label (story/plants.ts)
  if (s.id === "sell") {
    tutorialAct("fence"); // Barney's "Open a Window": say hello
    return showPanel(sellHtml(sv), "npc v6 fence");
  }
  if (s.id === "bench") return showPanel(benchHtml());
  if (s.id === "mirror") return act("look");
  if (s.id === "market") return showPanel(marketPanelHtml());
  if (s.id === "shelf") return showPanel(shelfPanelHtml(sv));
  if (s.id === "line") {
    const def = sv.base.items.find((it) => it.uid === s.uid)?.def;
    if (def && isLine(def)) return showPanel(linePanelHtml(def), "line");
    return;
  }
  if (s.id === "sal") return openNpc("sal"); // Sal's jobs, then his shop (salShopHtml, below the jobs)
  if (s.id === "med" || s.id === "press") return showPanel(craftHtml(s.id));
  if (s.id === "stash")
    return showPanel(`${head("Safe-deposit wall", `${stashUsed(sv)} of ${stashCapacity(sv)} slots used`)}<p class="quote">"Every box has a key. Most of them are yours."</p>
    <div class="stats"><div class="stat"><b>${sv.reserved.length}</b><span>loot waiting</span></div><div class="stat"><b>${sv.locker.length}</b><span>gear in the locker</span></div><div class="stat"><b>${stashCapacity(sv)}</b><span>slots</span></div></div>
    <p class="dim">Crafting and Sal's shop stop when the stash is full. Each safe-deposit wall adds 12 slots, the
    supply shelves 8 a level. ${sv.delivery?.length ?? 0} owned items wait safely in delivery and arrive automatically
    when space opens.</p>`);
  if (s.id === "generator")
    return showPanel(
      `${head("Vault generator", "running")}<p class="quote">"Don't touch the red one."</p><p>It powers the ammo press and the second bank of ceiling lamps.${has(sv, "press") ? " The press is running." : " Build the Coin-Op Ammo Press to use the power."}</p>`,
    );
}
/** a panel button's action (data-a): each station's handler takes its own; the rest are jobs and dialogue */
export function act(a: string) {
  if (a === "petshop") return openPets();
  if (a.startsWith("food:")) return foodAction(a);
  if (launchAct(a)) return;
  if (a === "look") {
    closePanel();
    room.onMirror();
    return;
  }
  if (craftAct(a) || fenceAct(a) || benchAct(a)) return;
  if (a.startsWith("facup:")) return payLevel(a.slice(6) as FacilityId);
  if (pinAct(a)) return;
  if (questAct(a)) return; // jobs and dialogue (story/vault.ts)
  shopAct(a);
}
