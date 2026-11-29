// How is the gun held, right now? A dev probe for tools/gunhold.mjs (the capture sheets of every gun in every held
// state at the game camera; Moo 2026-11-28: "the way he holds all kinds of guns requires improvement"), reached as
// window.__ui.holdShot under ?dev. It puts the local player in a held state the way tools/gunclip.mjs does, leaves that
// frame on the canvas for the tool to copy, and measures the hold: where the gun points against the aim, how far the
// off hand is from its place on the gun, and where the muzzle is (the round leaves from there, so a hold that moves it
// moves the shot's origin: combat/combat.ts shoot).
import * as THREE from "three";
import { G } from "../core/state";
import { localPlayer } from "../core/players";
import { enterHold, type HoldState } from "./holdclip";

export type HoldFacts = {
  /** degrees between the gun's barrel and the aim, on the ground plane; and the barrel's pitch (up is positive) */
  yawOff: number;
  pitch: number;
  /** the off hand's distance from the gun, world units: from its place on the fore-end, anywhere between the grip
   *  and the support point (-1: a one-hand gun) */
  offHand: number;
  /** the muzzle from the hero's feet: along the aim, to the aim's right, up */
  muzzle: [number, number, number];
  /** where a round fired now would start, the same way: the muzzle, or its place on the aim while the gun is
   *  carried (core/raid-render.ts aimedMuzzle) */
  origin: [number, number, number];
  /** where the hero's chest is on the canvas, in canvas pixels */
  at: [number, number];
};

const A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  C = new THREE.Vector3(),
  Q = new THREE.Quaternion();
const DEG = 180 / Math.PI;

const D = new THREE.Vector3();
/** a point from the hero's feet, in the aim's frame: along the aim, to its right, up */
const inAim = (v: THREE.Vector3, fx: number, fz: number): [number, number, number] => [
  v.x * fx + v.z * fz,
  -v.x * fz + v.z * fx,
  v.y,
];
/** how far a hand is from the gun's fore-end: the stretch from the grip to the support point */
function foreEndGap(hand: THREE.Vector3, grip: THREE.Vector3, support: THREE.Object3D) {
  const along = support.getWorldPosition(D).sub(grip),
    k = Math.max(0, Math.min(1, hand.clone().sub(grip).dot(along) / along.lengthSq()));
  return grip.addScaledVector(along, k).distanceTo(hand);
}

/** hold the state, leave its last frame drawn, and report the hold */
export function holdShot(state: HoldState = {}): HoldFacts {
  const me = localPlayer(),
    leave = enterHold(state),
    gun = me.gun;
  me.rig.root.updateMatrixWorld(true);
  const barrel = A.set(0, 0, 1).applyQuaternion(gun.root.getWorldQuaternion(Q)),
    yaw = Math.atan2(barrel.x, barrel.z),
    fx = Math.sin(me.aimYaw),
    fz = Math.cos(me.aimYaw);
  let off = yaw - me.aimYaw;
  off = Math.atan2(Math.sin(off), Math.cos(off));
  const pitch = Math.asin(Math.max(-1, Math.min(1, barrel.y))) * DEG;
  const m = gun.muzzle.getWorldPosition(B).sub(me.pp),
    held = gun.root.visible && gun.hold === "two" && !!gun.support,
    hand = held ? foreEndGap(me.rig.sockets.handL.getWorldPosition(A), gun.root.getWorldPosition(C), gun.support!) : -1;
  const facts: HoldFacts = {
    yawOff: off * DEG,
    pitch,
    offHand: hand,
    muzzle: inAim(m, fx, fz),
    origin: me.aimedMuzzle.active ? inAim(B.copy(me.aimedMuzzle.position).sub(me.pp), fx, fz) : inAim(m, fx, fz),
    at: [0, 0],
  };
  const canvas = G.stage.renderer.domElement,
    chest = A.copy(me.pp)
      .setY(me.pp.y + 1)
      .project(G.stage.camera);
  facts.at = [(chest.x * 0.5 + 0.5) * canvas.width, (0.5 - chest.y * 0.5) * canvas.height];
  G.stage.render(1 / 60, 0); // the frame the tool copies: renderRaid poses, the stage draws
  leave();
  return facts;
}
