// The workbench (code-health D, split from home/bunker.ts): the three upgrades (the Extended Mag is an attachment it
// builds), repairs and its level row.
import { gunOf } from "../combat/guns";
import { refreshGun } from "../combat/gunstats";
import { itemType, own } from "../loot/instances";
import * as THREE from "three";
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { save } from "../core/save";
import { floatText, burst, popIn } from "../../fx";
import { repairAll } from "../loot/equipment-actions";
import { repairBill } from "../ui/equipui";
import { has, levelOf, repairFactor } from "./facilities";
import { levelRowHtml } from "./vaultpanels";
import { head } from "./plate";
import { debit } from "../core/wallet";
import { localPlayer } from "../core/players";
import { vault } from "./vault-port";
import { stations } from "./bunker-state";
import { atFac, facObj, refreshFixtures } from "./vault-room";
import { closePanel, money } from "./vault-panel";
import { PRICES } from "./station-shop";
import { payLabel } from "../ui/paylabel";

function repairRow() {
  const bill = Math.ceil(repairBill(G.save.gear, G.save.locker) * repairFactor(G.save));
  return `<div class="row"><b>Patch up your gear</b><small>${bill ? "Repairs every worn and stored piece to full condition" : "All your gear is in top shape"}</small>${bill ? `<button class="act" data-a="repairAll" ${G.save.money < bill ? "disabled" : ""}>${payLabel("Repair", bill)}</button>` : `<em class="act">Done</em>`}</div>`;
}
/** one upgrade row at the workbench: what it does and its price, or Done */
function upgradeRow(k: "mag" | "pack" | "heart", name: string, desc: string) {
  const c = PRICES[k][G.save.upgrades[k]];
  const pay =
    c === undefined
      ? `<em class="act">Done</em>`
      : `<button class="act" data-a="up:${k}" ${G.save.money < c ? "disabled" : ""}>${payLabel("Buy", c)}</button>`;
  // a greyed Buy says why, on its own row: the price is on the button and the shortfall is here
  const short =
    c !== undefined && G.save.money < c ? ` <span class="why">You need 🍌 ${c - G.save.money} more.</span>` : "";
  return `<div class="row"><b>${name}</b><small>${desc}${short}</small>${pay}</div>`;
}
const hasExtMag = () =>
  G.save.guns.some((g) => g?.atts.mag && itemType(g.atts.mag) === "att_mag_ext") ||
  G.save.locker.some((i) => itemType(i) === "att_mag_ext");
export function benchHtml() {
  const magNote = "A magazine attachment: half as many rounds again (the Kingpin holds 12 instead of 8)";
  const mag = upgradeRow("mag", "Extended Mag", magNote + (hasExtMag() ? ". You already have one" : ""));
  const pack = upgradeRow("pack", "Bigger Pack", "2 more pack slots");
  const heart = upgradeRow("heart", "Banana Breakfast", "25 more max HP");
  const rows = `<div class="rows">${mag}${pack}${heart}${repairRow()}${levelRowHtml(G.save, "bench")}</div>`;
  const lock = `<p class="dim" style="margin-top:10px">🔒 Contraband Carbine arrives with the Smuggler Caves.</p>`;
  return `${head("Workbench", benchSub())}${rows}${lock}`;
}
const benchSub = () => `Level ${levelOf(G.save, "bench")} · 🍌 ${G.save.money} to spend`;
/** the workbench: an upgrade, or patch up all your gear */
export function benchAct(a: string): boolean {
  const me = localPlayer();
  const sv = G.save;
  if (a.startsWith("up:")) {
    const k = a.slice(3) as "mag" | "pack" | "heart",
      c = PRICES[k][sv.upgrades[k]];
    // the workbench makes them: no bench, no upgrades (PROGRESSION.md: it is the first build)
    const paid = c !== undefined && has(sv, "bench") && debit(sv, "upgrade", c, { note: k });
    if (!paid) {
      sfx("nope");
      return true;
    }
    sv.upgrades[k]++;
    if (k === "mag") {
      const kp = sv.guns.find((g) => g && gunOf(g.inst)?.id === "kingpin45");
      if (kp && !kp.atts.mag) kp.atts.mag = own("att_mag_ext");
      else sv.locker.push(own("att_mag_ext"));
      refreshGun(me);
    } // the bench builds the magazine attachment: fitted on the Kingpin, or into the locker if a mag is on
    save(sv);
    sfx("buy");
    money();
    refreshFixtures();
    closePanel();
    const f = facObj("bench")?.getObjectByName(`fx_${k}`);
    if (f) {
      popIn(f, 0, 0.42, f.scale.x || 1);
      burst(f.getWorldPosition(new THREE.Vector3()), 24, "#ffd84a", 1);
    }
    G.stage.trauma = 0.2;
    floatText(
      { mag: "Extended Mag!", pack: "Bigger Pack!", heart: "Banana Breakfast!" }[k],
      atFac("bench", 3),
      "#fff3c4",
      30,
    );
    return true;
  }
  if (a === "repairAll") {
    const paid = repairAll(me, repairFactor(sv)); // the workbench's level makes repairs cheaper
    if (paid > 0) {
      sfx("buy");
      money();
      floatText(`Gear repaired: 🍌 ${paid}`, atFac("bench"), "#fff3c4", 24);
    } else sfx("nope");
    const st = stations.find((q) => q.id === "bench");
    if (st) vault.open(st);
    return true;
  }
  return false;
}
