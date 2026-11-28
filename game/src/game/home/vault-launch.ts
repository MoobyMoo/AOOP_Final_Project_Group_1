// Leaving the vault (code-health D, split from home/bunker.ts): the destination board and the Banana Express. Launch
// pays once (core/deployment.ts refuses a second call while one is pending), waits 0.5 s (Duckov's MapSelectionView
// delay), then the pod sequence and the curtain; onDeploy (main.ts) builds the raid behind it.
import { randomId } from "../loot/instances";
import * as THREE from "three";
import { G, V } from "../core/state";
import { sfx } from "../core/audio";
import { commitSave } from "../core/save";
import { floatText, burst, squash, tween, easeInOut } from "../../fx";
import { destinationsHtml, confirmHtml, showCurtain, POD_DOOR_OPEN, POD_GAUGE_REST, POD_PAD } from "./dispatch";
import { deploy, destOf, type DeployRequest } from "../core/deployment";
import { localPlayer } from "../core/players";
import { pp, room } from "./bunker-state";
import { closePanel, money, showPanel } from "./vault-panel";
import { coopAct, crewHtml } from "../net/coop-ui";

// ---------------------------------------------------------------- leaving: the Banana Express
/** Launch: pay once (core/deployment.ts refuses a second call while one is pending), wait 0.5 s (Duckov's
 *  MapSelectionView delay), then the pod: step in, the door swings shut, the gauge climbs, squash, whoosh up the pipe,
 *  and the curtain. onDeploy (main.ts) builds the raid behind the curtain. */
function launch(id: string, instant = false): boolean {
  const me = localPlayer();
  if (room.launching) return false;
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
export const followLaunch = (id: string) => launch(id);
function podSequence(req: DeployRequest) {
  const from = pp.clone(),
    into = new THREE.Vector3(POD_PAD.x, 0, POD_PAD.z),
    p = room.pod!;
  sfx("step");
  tween(
    0.45,
    (k) => {
      pp.lerpVectors(from, into, easeInOut(k));
      room.lift = Math.sin(k * Math.PI) * 0.25 + k * POD_PAD.y;
      room.face = 0;
    },
    () => {
      sfx("door");
      tween(0.25, (k) => {
        p.door.rotation.y = POD_DOOR_OPEN * (1 - k);
        p.gauge.rotation.z = POD_GAUGE_REST - k * 1.2;
      });
      tween(
        0.35,
        (k) => {
          room.squish = 1 - 0.28 * Math.sin(k * Math.PI * 0.5);
          p.gauge.rotation.z = 0.7 - k * 2.2;
        },
        () => {
          sfx("thunk");
          sfx("dash");
          squash(p.root, 0.08, 0.3);
          G.stage.trauma = 0.3;
          burst(new THREE.Vector3(0, 0.6, -11), 26, "#f3ead6", 1.2);
          tween(
            0.4,
            (k) => {
              room.squish = 0.72 + k * 0.8;
              room.lift = POD_PAD.y + k * k * 11;
            },
            () => {
              showCurtain(req.name, destOf(req.destinationId)?.region ?? "");
              setTimeout(() => room.onDeploy(req), 120);
            },
          );
        },
        0.25,
      );
    },
  );
}
/** the launch pad and the destination board: straight to the beach (the pacing bot and old callers), a destination,
 *  its confirm, the launch */
export function launchAct(a: string): boolean {
  const sv = G.save;
  if (a === "deploy") {
    launch("beach", true);
    return true;
  }
  if (a.startsWith("deploy:")) {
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
    showPanel(confirmHtml(a.slice(5), sv), "dest confirm");
    return true;
  }
  if (a.startsWith("launch:")) {
    launch(a.slice(7));
    return true;
  }
  return false;
}
