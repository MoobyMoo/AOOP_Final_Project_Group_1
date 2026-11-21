// Shared shot serialization for co-op raids (net/host.ts and net/guest.ts).
import type { ShotAim, Shooter, ShotGun } from "../combat/combat";
import { writeShot } from "./events";
import { gunIndex } from "./protocol";
import type { Writer } from "./wire";

/** pack a fired shot (host, enemy or guest) into a MSG.SHOT payload */
export function packFiredShot(
  w: Writer,
  shooter: Shooter,
  gun: ShotGun,
  aim: ShotAim,
  dmg: number,
  who: number,
  enemyId: number,
  head: number,
) {
  return writeShot(w, {
    shooter: who,
    enemyId,
    gun: gunIndex(gun.id),
    x: shooter.from.x,
    y: shooter.from.y,
    z: shooter.from.z,
    dmg,
    speed: gun.bulletSpeed,
    range: gun.range,
    crit: !!aim.crit,
    head,
    yaws: [...aim.yaws],
  });
}
