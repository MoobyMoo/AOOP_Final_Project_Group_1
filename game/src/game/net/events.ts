// The co-op events (research/coop/PROTO.md "Wire"): one-off, reliable messages. SHOT (a round fired, either way),
// HIT (an enemy hurt by a player, host to guest), HURT (the guest hurt, host to guest), and MELEE, HEAL and TELEPORT
// (a few numbers, guest to host). The message kinds are protocol.ts MSG.
import { MSG, gunAt, gunIndex } from "./protocol";
import { Reader, type Writer } from "./wire";

// ---------------------------------------------------------------- events
export const SHOOTER = { enemy: 0, host: 1, guest: 2 } as const;
export type WireShot = {
  shooter: number;
  enemyId: number;
  gun: number;
  x: number;
  y: number;
  z: number;
  /** damage per projectile, crit already applied */
  dmg: number;
  speed: number;
  range: number;
  crit: boolean;
  /** the enemy whose head the shot was aimed at (0xffff: none) */
  head: number;
  yaws: number[];
};
export function writeShot(w: Writer, s: WireShot) {
  w.reset().u8(MSG.SHOT).u8(s.shooter).u16(s.enemyId).u8(s.gun).f32(s.x).f32(s.y).f32(s.z);
  w.u16(s.dmg)
    .f32(s.speed)
    .f32(s.range)
    .u8(s.crit ? 1 : 0)
    .u16(s.head)
    .u8(s.yaws.length);
  for (const y of s.yaws) w.f32(y);
  return w.finish();
}
export function readShot(bytes: Uint8Array): WireShot {
  const r = new Reader(bytes);
  r.u8();
  const s: WireShot = {
    shooter: r.u8(),
    enemyId: r.u16(),
    gun: r.u8(),
    x: r.f32(),
    y: r.f32(),
    z: r.f32(),
    dmg: r.u16(),
    speed: r.f32(),
    range: r.f32(),
    crit: r.u8() === 1,
    head: r.u16(),
    yaws: [],
  };
  const n = r.u8();
  for (let i = 0; i < n; i++) s.yaws.push(r.f32());
  r.done();
  return s;
}
export type WireHit = {
  enemyId: number;
  n: number;
  crit: boolean;
  kill: boolean;
  armoured: boolean;
  /** the guest's own round or swing */
  mine: boolean;
  /** a kill's record (Enemy.ko), for the guest's jobs that name a weapon or a headshot: the last hit was a headshot,
   *  and the weapon (a gun id or "briefcase"; "" when unknown) */
  head: boolean;
  weapon: string;
  x: number;
  y: number;
  z: number;
};
/** the weapon byte: a gun's index (protocol.ts gunIndex; 255 = none), or the briefcase */
const BRIEFCASE_BYTE = 254;
export function writeHit(w: Writer, h: WireHit) {
  const f = (h.crit ? 1 : 0) | (h.kill ? 2 : 0) | (h.armoured ? 4 : 0) | (h.mine ? 8 : 0) | (h.head ? 16 : 0);
  const weapon = h.weapon === "briefcase" ? BRIEFCASE_BYTE : gunIndex(h.weapon);
  return w.reset().u8(MSG.HIT).u16(h.enemyId).u16(h.n).u8(f).u8(weapon).f32(h.x).f32(h.y).f32(h.z).finish();
}
export function readHit(bytes: Uint8Array): WireHit {
  const r = new Reader(bytes);
  r.u8();
  const enemyId = r.u16(),
    n = r.u16(),
    f = r.u8(),
    b = r.u8();
  const weapon = b === BRIEFCASE_BYTE ? "briefcase" : (gunAt(b) ?? "");
  const h = { enemyId, n, crit: !!(f & 1), kill: !!(f & 2), armoured: !!(f & 4), mine: !!(f & 8), head: !!(f & 16) };
  const out = { ...h, weapon, x: r.f32(), y: r.f32(), z: r.f32() };
  r.done();
  return out;
}
export type WireHurt = { n: number; fromX: number; fromZ: number; armoured: boolean; src: string };
export function writeHurt(w: Writer, h: WireHurt) {
  return w
    .reset()
    .u8(MSG.HURT)
    .u16(h.n)
    .f32(h.fromX)
    .f32(h.fromZ)
    .u8(h.armoured ? 1 : 0)
    .str(h.src)
    .finish();
}
export function readHurt(bytes: Uint8Array): WireHurt {
  const r = new Reader(bytes);
  r.u8();
  const h = { n: r.u16(), fromX: r.f32(), fromZ: r.f32(), armoured: r.u8() === 1, src: r.str() };
  r.done();
  return h;
}
/** a small message of numbers: MELEE (aim yaw), HEAL (id, amount), TELEPORT (x, z) */
export function writeNumbers(w: Writer, kind: number, values: readonly number[]) {
  w.reset().u8(kind);
  for (const v of values) w.f32(v);
  return w.finish();
}
export function readNumbers(bytes: Uint8Array): number[] {
  const r = new Reader(bytes),
    out: number[] = [];
  r.u8();
  while (r.left >= 4) out.push(r.f32());
  r.done();
  return out;
}
