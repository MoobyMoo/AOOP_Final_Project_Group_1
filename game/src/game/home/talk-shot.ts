// The camera while you talk to someone in the vault (research/ux/AFFORDANCE_AUDIT.md 6.3). Duckov cuts to a close-up
// of the speaker and hides its HUD (research/duckov-footage/frames/INDEX.md section 6, 06:34 and 11:20); ours stood
// at the vault's usual distance with everything on. The vault already has a close shot it blends by weight (camShot:
// the pod's send, Double or Nothing), so a talk borrows it: the focus eases to a point between the two of them, nearer
// the speaker, and in. An ease, not a cut, to match the vault's soft camera (ours). The raid's camera is left alone:
// the world keeps moving there.
import { tween, easeInOut } from "../../fx";
import { tuneObject } from "../core/tune";
import type { NpcId } from "../core/quests";
import { vs } from "../story/vault-cast";
import { camShot, pp, room } from "./bunker-state";

/** the talk shot: how close, how steep, how far toward the speaker, and the eases in and out (seconds) */
export const TALK_SHOT = tuneObject(
  "talkshot",
  { dist: 19, pitch: 40, toSpeaker: 0.7, inS: 0.4, outS: 0.3 },
  {
    dist: { min: 8, max: 32, step: 1, label: "talk shot distance (the vault's is 32)" },
    pitch: { min: 20, max: 60, step: 1, label: "talk shot pitch (degrees)" },
    toSpeaker: { min: 0, max: 1, step: 0.02, label: "focus: 0 = the hero, 1 = the speaker" },
    inS: { min: 0, max: 1.5, step: 0.05, label: "ease in (s)" },
    outS: { min: 0, max: 1.5, step: 0.05, label: "ease out (s)" },
  },
  { note: "the vault's camera while a conversation is open (home/talk-shot.ts)" },
);
let on = false;
const talking = () => !!room.panel?.classList.contains("npc");

/** a talk opens with someone placed in the vault: ease the camera onto them */
export function talkShot(id: NpcId) {
  const p = vs.placed.find((q) => q.id === id);
  if (!p || room.launching || on) return;
  on = true;
  const k = TALK_SHOT.toSpeaker;
  camShot.focus.set(pp.x + (p.at.x - pp.x) * k, 1.0, pp.z + (p.at.z - pp.z) * k);
  camShot.dist = TALK_SHOT.dist;
  camShot.pitch = TALK_SHOT.pitch;
  camShot.yaw = null;
  const from = camShot.w;
  tween(TALK_SHOT.inS, (t) => {
    if (on) camShot.w = from + (1 - from) * easeInOut(t);
  });
}
/** each vault frame: the conversation closed (however it closed), so the camera eases back. True on that frame */
export function stepTalkShot(): boolean {
  if (!on || talking()) return false;
  on = false;
  const from = camShot.w;
  tween(TALK_SHOT.outS, (t) => {
    if (!on) camShot.w = from * (1 - easeInOut(t));
  });
  return true;
}
