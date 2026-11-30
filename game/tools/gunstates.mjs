// The held states the gun tools put the monkey in (tools/gunclip.mjs measures the gun against the body in each,
// tools/gunhold.mjs takes its picture). One table, so the two never disagree about what "reload_mid" is. The fields
// are dev/holdclip.ts HoldState.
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
const SPRINT = { speed: 6.9, sprint: true };
const DASH = { roll: 0.55, speed: 8 };
/** the states where the gun is out but not on the aim: the sprint (actors/player.ts sets it), a loot screen, a heal,
 *  the draw after a swap. And the ways between: a few frames into the carry from the aim and from a dash, and a few
 *  frames out of it, because two clean poses can still pass through the body on the way from one to the other. */
export const BUSY_STATES = {
  sprint_start: { ...SPRINT, from: {}, frames: 5 },
  sprint: SPRINT,
  sprint_stop: { from: SPRINT, frames: 4 },
  dash_to_sprint: { ...SPRINT, from: DASH, frames: 5 },
  dash_stop: { from: DASH, frames: 4 },
  search: { search: true },
  heal: { use: 0.5 },
  draw: { draw: 0.06 },
};
