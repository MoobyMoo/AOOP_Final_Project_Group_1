// The Grove Keeper in a raid: his panel (talk, trade, the root cellar hint), his trades paid from your wallet into your
// pack, and the context the job log reads. Split from story/raid.ts (code-health C).
import * as THREE from "three";
import { G } from "../core/state";
import { hud } from "../ui/hud";
import { commitSave } from "../core/save";
import { sfx } from "../core/audio";
import { checkpointInventory } from "../core/raid-journal";
import { debit } from "../core/wallet";
import { accept, questOf, track, unlocked } from "../core/quests";
import { payQuest } from "../core/settlement";
import { own } from "../loot/instances";
import { giveItem, sortPack } from "../loot/loot-search";
import { placeItem } from "../loot/crates";
import { groundHeight } from "../world/terrain-height";
import { floatText, burst } from "../../fx";
import { dialogueHtml, esc } from "./dialogue";
import { type GuideCtx } from "./guidance";
import { mountDialogue } from "./typewriter";
import { mountScrollCues } from "../ui/scrollcue";
import { focusFirst } from "../ui/menunav";
import { localPlayer } from "../core/players";
import { storyRun } from "./raid-state";
import { payLabel } from "../ui/paylabel";

/** the Keeper's trades this raid (bananas from your wallet; what you buy goes into your pack) */
export const TRADES = [
  {
    item: "bandage",
    price: 10,
    n: 3,
    name: "Leaf wraps",
    small: "Bandages, wrapped by Keeper hands. Heals a little, fast",
  },
  { item: "smoothie", price: 30, n: 2, name: "Seed-pod tonic", small: "Thick and sweet. Heals a lot, slowly" },
  {
    item: "keeper_carving",
    price: 90,
    n: 1,
    name: "Keeper seed carving",
    small: "A tiny carved lantern. Epic: it goes on your trophy wall",
  },
  {
    item: "honey_pot",
    price: 34,
    n: 2,
    name: "Mangrove honey",
    small: "For your own lanterns. Or smoothies. The Keeper doesn't judge",
    unlock: "keeper:honey",
  },
] as { item: string; price: number; n: number; name: string; small: string; unlock?: string }[];
export const raidCtx = (): GuideCtx => {
  const me = localPlayer();
  return { scene: "raid", pack: me.pack, sellable: 0 };
};
// ---------------------------------------------------------------- the Keeper's panel (raid: the world keeps moving)
function keeperExtra() {
  return `<h4>Trades <span class="q3-dim">🍌 ${G.save.money}</span></h4><div class="rows">${TRADES.filter(
    (t) => !t.unlock || unlocked(G.save, t.unlock),
  )
    .map((t) => {
      const left = storyRun.stock[t.item] ?? 0;
      return `<div class="row"><b>${esc(t.name)}</b><small>${esc(t.small)}${left ? ` · ${left} left` : " · gone for now"}</small><button class="act" data-a="trade:${t.item}" ${left && G.save.money >= t.price ? "" : "disabled"}>${payLabel("Buy", t.price)}</button></div>`;
    })
    .join("")}</div>`;
}
export function openKeeper(lines?: string[]) {
  const me = localPlayer();
  closePanel(false);
  storyRun.panel = document.createElement("div");
  storyRun.panel.className = "panel npc raid v6";
  storyRun.panel.innerHTML = dialogueHtml("keeper", G.save, {
    lines,
    items: me.pack,
    pack: me.pack,
    extra: keeperExtra(),
    ctx: raidCtx(),
  });
  storyRun.panel.style.pointerEvents = "auto";
  document.getElementById("ui")!.appendChild(storyRun.panel);
  storyRun.panel
    .querySelectorAll<HTMLButtonElement>("button[data-a]")
    .forEach((b) => (b.onclick = () => keeperAct(b.dataset.a!)));
  mountDialogue(storyRun.panel);
  mountScrollCues(storyRun.panel);
  focusFirst(storyRun.panel); // the keyboard contract: the focus lands on the default (her lines read first)
  if (!lines) sfx("ui");
}
export function closePanel(sound = true) {
  if (!storyRun.panel) return;
  storyRun.panel.remove();
  storyRun.panel = null;
  if (sound) sfx("ui");
}
function keeperAct(a: string) {
  const me = localPlayer();
  const [k, verb, id] = a.split(":");
  if (k === "trade") {
    const t = TRADES.find((q) => q.item === verb && (!q.unlock || unlocked(G.save, q.unlock)));
    if (!t || !(storyRun.stock[t.item] > 0) || G.save.money < t.price) {
      sfx("nope");
      return;
    }
    if (!giveItem(me, own(t.item))) {
      sfx("nope");
      hud.toast("Your pack is full");
      return;
    }
    if (!debit(G.save, "trade", t.price, { note: t.item })) {
      sfx("nope");
      return;
    }
    storyRun.stock[t.item]--;
    checkpointInventory(true);
    G.save = commitSave(G.save);
    sfx("cash");
    floatText(`−🍌 ${t.price}`, me.pp.clone().setY(2.6), "#fff3c4", 22);
    openKeeper(["A fair trade. The island approves."]);
    return;
  }
  if (k !== "q") return;
  if (verb === "accept") {
    if (accept(G.save, id)) {
      storyRun.dirty = true;
      sfx("buy");
      hud.toast(`◆ Job taken: <b>${esc(questOf(id)!.title)}</b>`);
    }
    openKeeper();
    return;
  }
  if (verb === "track") {
    track(G.save, id);
    storyRun.dirty = true;
    openKeeper();
    return;
  }
  if (verb === "turnin") {
    let paid: ReturnType<typeof payQuest> = null;
    try {
      paid = payQuest(G.save, id, { pack: me.pack, slots: me.packSlots });
    } catch (e) {
      console.error("job payout refused", e);
    }
    if (!paid || !paid.pack) {
      sfx("nope");
      openKeeper();
      return;
    }
    G.save = commitSave(paid.save);
    me.pack.length = 0;
    me.pack.push(...paid.pack);
    sortPack(me);
    for (const inst of paid.drop) placeItem(inst, me.pp.x + 0.8, me.pp.z + 0.8);
    checkpointInventory(true);
    hud.pack();
    sfx("rare");
    burst(
      new THREE.Vector3(
        storyRun.keeper!.x,
        groundHeight(storyRun.keeper!.x, storyRun.keeper!.z) + 1.6,
        storyRun.keeper!.z,
      ),
      24,
      "#9dffb0",
      1,
    );
    if (cellarHint())
      hud.banner(
        "A secret: the Keepers' root cellar",
        "Under the great mangrove at the end of the Rootwalk. It fills again each raid",
      );
    openKeeper(questOf(id)!.done);
    return;
  }
}
const cellarHint = () => unlocked(G.save, "secret:root-cellar");
