// Leaving the vault (code-health D, split from home/bunker.ts): the destination board and the Banana Express. Launch
// pays once (core/deployment.ts refuses a second call while one is pending), waits 0.5 s (Duckov's MapSelectionView
// delay), then the send (home/pod-send.ts: in through the door, sealed, scanned, dissolved up the tube) and the
// curtain; onDeploy (main.ts) builds the raid behind it.
import { randomId } from "../loot/instances";
import { G, V } from "../core/state";
import { sfx } from "../core/audio";
import { commitSave, save } from "../core/save";
import { floatText } from "../../fx";
import { destinationsHtml, confirmHtml, showCurtain } from "./dispatch";
import { prepackForRaid } from "./prepack";
import { podSend } from "./pod-send";
import { deploy, destOf, type DeployRequest } from "../core/deployment";
import { localPlayer } from "../core/players";
import { room } from "./bunker-state";
import { closePanel, money, showPanel } from "./vault-panel";
import { coopAct, crewHtml } from "../net/coop-ui";
import { coop } from "../net/coop";

// ---------------------------------------------------------------- leaving: the Banana Express
/** Launch: pay once (core/deployment.ts refuses a second call while one is pending), wait 0.5 s (Duckov's
 *  MapSelectionView delay), then the send (home/pod-send.ts) and the curtain. onDeploy (main.ts) builds the raid
 *  behind the curtain. */
function launch(id: string, instant = false): boolean {
  const me = localPlayer();
  if (room.launching) return false;
  if (id === "final-evacuation" && coop.role !== null) {
    sfx("nope");
    floatText("Leave the crew before starting the solo final mission.", V(0, -9, 2.6), "#ffb648", 22);
    return false;
  }
  if (me.useItem) {
    sfx("nope");
    return false;
  }
  if (G.save.deployReceipt) {
    sfx("nope");
    floatText("Reload to finish the pending fare refund.", V(0, -9, 2.6), "#ffb648", 22);
    return false;
  }
  const outbound = structuredClone(G.save);
  let r: ReturnType<typeof deploy>;
  try {
    r = deploy(id, outbound, (next) => {
      next.deployReceipt = { id: randomId(), paid: destOf(id)!.cost };
      G.save = commitSave(next);
    });
  } catch {
    sfx("nope");
    floatText("Could not save. Fare not paid.", V(0, -9, 2.6), "#ffb648", 22);
    return false;
  }
  if (!r.ok) {
    sfx("nope");
    floatText(r.reason, V(0, -9, 2.6), "#ffb648", 22);
    return false;
  }
  room.launching = true;
  room.panel?.querySelectorAll("button").forEach((b) => (b.disabled = true));
  closePanel();
  money();
  room.board?.refresh(G.save);
  if (r.req.paid) floatText(`Fare −🍌 ${r.req.paid}`, V(0, -9, 3), "#fff3c4", 24);
  if (instant) {
    room.onDeploy(r.req);
    return true;
  }
  setTimeout(() => podSequence(r.req), 500);
  return true;
}
/** a co-op guest boards when its host launches (net/coop.ts): the pod and the fare as usual; false if it can't go */
/** a co-op guest rides along on the host's launch (net/coop-ui.ts): it has no confirm step of its own, so it packs here
 *  (home/prepack.ts), unless it already packed at its own confirm this visit */
export const followLaunch = (id: string) => {
  if (!room.prepacked) prepackForRaid(G.save);
  room.prepacked = true;
  return launch(id);
};
/** the send (home/pod-send.ts), then the curtain; onDeploy (main.ts) builds the raid behind it */
function podSequence(req: DeployRequest) {
  podSend(room.pod!, () => {
    showCurtain(req.name, destOf(req.destinationId)?.region ?? "");
    setTimeout(() => room.onDeploy(req), 120);
  });
}
/** the launch pad and the destination board: straight to the beach (the pacing bot and old callers), a destination,
 *  its confirm, the launch */
export function launchAct(a: string): boolean {
  const sv = G.save;
  // an instant launch (the pacing bot, old callers) has no confirm step: it packs here
  if (a === "deploy") {
    prepackForRaid(sv);
    launch("beach", true);
    return true;
  }
  if (a.startsWith("deploy:")) {
    prepackForRaid(sv);
    launch(a.slice(7), true);
    return true;
  }
  if (a === "dests") {
    showPanel(destinationsHtml(sv, crewHtml()), "dest");
    return true;
  }
  if (coopAct(a)) return true;
  if (a.startsWith("dest:")) {
    sfx("ui");
    // into the home pack now, where you can see it (home/prepack.ts); once a visit, so what you take out stays out
    const packed = room.prepacked ? [] : prepackForRaid(sv);
    room.prepacked = true;
    save(sv);
    showPanel(confirmHtml(a.slice(5), sv, packed), "dest confirm");
    return true;
  }
  if (a.startsWith("launch:")) {
    launch(a.slice(7));
    return true;
  }
  return false;
}
