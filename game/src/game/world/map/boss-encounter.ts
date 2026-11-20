// Foreman Knucklebark's encounter, his yard's props and arena (world/map/grove.ts places the rest of the
// plantation). Data only.
import { BOSS } from "../../ai/bossdata";
import type { Spawn } from "./types";

export const BOSS_ENCOUNTER = {
  x: 1,
  z: 48.5,
  retreat: { x: -24, z: 74 },
  radius: BOSS.yard,
  spawns: [
    { kind: "brute", x: 1, z: 48.5, group: "plantation-boss", tag: "plantation-foreman" },
    { kind: "wild", x: -5, z: 51.6, group: "plantation-boss", tag: "foreman-escort-0" },
    { kind: "wild", x: 6.4, z: 49.2, group: "plantation-boss", tag: "foreman-escort-1" },
  ] satisfies Spawn[],
};
