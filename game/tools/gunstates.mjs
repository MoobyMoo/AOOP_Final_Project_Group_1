// The held states the gun tools put the monkey in (tools/gunclip.mjs measures the gun against the body in each,
// tools/gunhold.mjs takes its picture). One table, so the two never disagree about what "reload_mid" is. The fields
// are dev/holdclip.ts HoldState; `frames` holds a state for less than the settle time, to catch a change part-way.
const PI = Math.PI;
/** every state the hero can be in with a gun out and ready (core/raid-render.ts poseHero picks the action) */
export const READY_STATES = {
  idle: {},
  walk: { speed: 2.3 },
  run: { speed: 4.6 },
  strafe_left: { speed: 3.5, moveVsAim: PI / 2 },
  strafe_right: { speed: 3.5, moveVsAim: -PI / 2 },
  backpedal: { speed: 3.5, moveVsAim: PI },
  fire_kick: { fire: 0.12 },
  fire_recover: { fire: 0.4 },
  fire_running: { fire: 0.12, speed: 4.6 },
  reload_start: { reload: 0.15 },
  reload_mid: { reload: 0.45 },
  reload_late: { reload: 0.75 },
  reload_running: { reload: 0.45, speed: 4.6 },
  hurt: { hurt: 0.3 },
  dash_start: { roll: 0.2, speed: 8 },
  dash_mid: { roll: 0.55, speed: 8 },
};
/** the states where the gun is out but not on the aim: the sprint (actors/player.ts sets it), a loot screen, a heal,
 *  the draw after a swap */
export const BUSY_STATES = {
  sprint: { speed: 6.9, sprint: true },
  sprint_start: { speed: 6.9, sprint: true, frames: 5 },
  search: { search: true },
  heal: { use: 0.5 },
  draw: { draw: 0.06 },
};
