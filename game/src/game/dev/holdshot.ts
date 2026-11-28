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
  /** the off hand's distance from the gun's support point, world units (-1: a one-hand gun) */
  offHand: number;
  /** the muzzle from the hero's feet: along the aim, to the aim's right, up */
  muzzle: [number, number, number];
  /** where the hero's chest is on the canvas, in canvas pixels */
  at: [number, number];
};

const A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  C = new THREE.Vector3(),
  Q = new THREE.Quaternion();
const DEG = 180 / Math.PI;

/** hold the state (frames: how long the eased layers get to settle; a short hold shows a transition mid-way), leave
 *  its last frame drawn, and report the hold */
export function holdShot(state: HoldState = {}, frames?: number): HoldFacts {
  const me = localPlayer(),
    leave = enterHold(state, frames),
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
    hand = held ? me.rig.sockets.handL.getWorldPosition(A).distanceTo(gun.support!.getWorldPosition(C)) : -1;
  const facts: HoldFacts = {
    yawOff: off * DEG,
    pitch,
    offHand: hand,
    muzzle: [m.x * fx + m.z * fz, -m.x * fz + m.z * fx, m.y],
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
