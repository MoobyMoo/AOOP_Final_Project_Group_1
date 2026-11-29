// The foreman's clip plan (ai/bossanim.ts), run from boss.test.ts (npm run test:boss). Holds the clips to the fight's
// tuned timings: every wind-up shows its clip from the first frame to the hit, the strike's contact frame lands on the
// hit, stuns and the roar fit their windows, and nothing jumps between frames.
import { BOSS } from "./bossdata";
import { createBossBrain, stepBoss, windupTime, type BossBrain, type BossEvent } from "./boss";
import { bossClip, bossDownClip, newBossAnim, walkieShown, ledgerOut, STRIKE_LEAD } from "./bossanim";
import type { BossClip } from "./bossanim";
import { CLIP_INFO, BOSS_BEATS } from "../actors/clipinfo";

type Check = (value: unknown, message: string) => void;
type Brain = Pick<BossBrain, "state" | "timer" | "attack" | "phase" | "stunKind">;
const DT = 1 / 60;
const near = (a: number, b: number, eps: number) => Math.abs(a - b) <= eps;

/** steps a state's timer down from `total` the way the brain does, collecting the clip each step */
function runState(brain: Brain, anim: ReturnType<typeof newBossAnim>, total: number, seconds = total) {
  brain.timer = total;
  const out: BossClip[] = [];
  for (let t = 0; t <= seconds + 1e-9; t += DT) {
    out.push({ ...bossClip(anim, brain) });
    brain.timer = Math.max(0, brain.timer - DT);
  }
  return out;
}
/** no clip jumps further in a step than its own speed allows (a loop's wrap and a clip change aside) */
function smooth(frames: BossClip[], check: Check, what: string) {
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    if (a.clip !== b.clip || !b.clip) continue;
    const loop = CLIP_INFO[b.clip].loop || b.clip === "charge_crouch";
    const step = Math.abs(b.u - a.u);
    check(loop || step < 0.2, `${what}: ${b.clip} jumps ${step.toFixed(2)} in one step`);
  }
}

export function bossAnimChecks(check: Check) {
  // every wind-up made of a wind-up clip and a strike: its clip from the first frame, the strike's contact on the
  // hit, in every phase
  const STRUCK = {
    swipe: { wind: "swipe_windup", strike: "swipe", beat: BOSS_BEATS.swipeContact },
    slam: { wind: "pound_windup", strike: "pound", beat: BOSS_BEATS.poundContact },
    toss: { wind: "toss_windup", strike: "toss", beat: BOSS_BEATS.tossRelease },
    drum: { wind: "toss_windup", strike: "toss", beat: BOSS_BEATS.tossRelease },
  } as const;
  for (const attack of ["swipe", "slam", "toss", "drum"] as const) {
    for (const phase of [1, 2, 3] as const) {
      const brain: Brain = { state: "windup", timer: 0, attack, phase, stunKind: null };
      const anim = newBossAnim();
      const total = windupTime(attack, phase);
      const frames = runState(brain, anim, total);
      const { wind, strike, beat } = STRUCK[attack];
      const lead = STRIKE_LEAD[attack === "drum" ? "toss" : attack];
      check(frames[0].clip === wind && frames[0].u === 0, `${attack} p${phase}: the wind-up clip opens the tell`);
      check(
        frames.every((f) => f.clip !== null),
        `${attack} p${phase}: a clip on every frame of the wind-up`,
      );
      const shown = frames.filter((f) => f.clip === wind).length * DT;
      check(shown >= total - lead - DT * 1.5, `${attack} p${phase}: the wind-up pose holds to the lead`);
      check(CLIP_INFO[wind].dur / (total - lead) <= 2, `${attack} p${phase}: under 2x speed`);
      // the hit: the brain leaves the wind-up; the strike plays on through the recovery
      brain.state = "recover";
      const after = runState(brain, anim, BOSS[attack].recover);
      check(after[0].clip === strike && near(after[0].u, beat, 0.03), `${attack} p${phase}: contact on the hit frame`);
      // the pound's recovery IS its clip (fists stuck, then pulled free): the window shows on his body to its end
      if (attack === "slam")
        check(after.at(-1)!.clip === "pound" && after.at(-1)!.u > 0.9, "the pound: stuck to the end");
      else check(after.at(-1)!.clip === null, `${attack} p${phase}: back to the walk by the end of the recovery`);
      smooth([...frames, ...after], check, `${attack} p${phase}`);
    }
  }
  check(
    near(CLIP_INFO.pound.dur - STRIKE_LEAD.slam, BOSS.slam.recover, 0.05),
    "the pound clip after its contact is as long as the pound's recovery (the stuck fists are the window)",
  );
  // the Backhand Double: the forehand has no wind-up clip. It starts as the backhand ends and its contact is the hit
  {
    const brain: Brain = { state: "windup", timer: 0, attack: "swipe2", phase: 1, stunKind: null };
    const anim = newBossAnim();
    const frames = runState(brain, anim, BOSS.swipe2.windup);
    check(frames[0].clip === "swipe2" && frames[0].u < 0.05, "the forehand opens on its first frame");
    check(near(STRIKE_LEAD.swipe2, BOSS.swipe2.windup, 0.02), "its contact is timed to its wind-up");
    brain.state = "recover";
    const after = runState(brain, anim, BOSS.swipe2.recover);
    check(after[0].clip === "swipe2" && near(after[0].u, BOSS_BEATS.swipe2Contact, 0.03), "contact on the hit frame");
    check(after.at(-1)!.clip === null, "back to the walk by the end of its recovery");
    smooth([...frames, ...after], check, "swipe2");
  }
  // the leap: the crouch over the wind-up, one arc over the flight, the landing through the recovery
  for (const phase of [1, 2, 3] as const) {
    const brain: Brain = { state: "windup", timer: 0, attack: "leap", phase, stunKind: null };
    const anim = newBossAnim();
    const crouch = runState(brain, anim, windupTime("leap", phase));
    check(
      crouch.every((f) => f.clip === "leap_windup") && crouch[0].u === 0 && crouch.at(-1)!.u > 0.9,
      `leap p${phase}: the crouch fills the wind-up`,
    );
    brain.state = "active";
    const air = runState(brain, anim, BOSS.leap.flight);
    check(
      air.every((f) => f.clip === "leap_air") && air[0].u < 0.05 && air.at(-1)!.u > 0.95,
      `leap p${phase}: one arc over the flight`,
    );
    brain.state = "recover";
    const land = runState(brain, anim, BOSS.leap.recover);
    check(land[0].clip === "leap_land" && land[0].u < 0.05, `leap p${phase}: the landing on the frame he comes down`);
    check(land.at(-1)!.clip === "leap_land", `leap p${phase}: down on his fists for the whole window`);
    smooth([...crouch, ...air, ...land], check, `leap p${phase}`);
  }
  check(near(CLIP_INFO.leap_air.dur, BOSS.leap.flight, 1e-6), "the air clip is as long as the flight");
  check(near(CLIP_INFO.leap_land.dur, BOSS.leap.recover, 1e-6), "the landing clip is as long as its recovery");
  // the charge: down on all fours through aim and lock, the run, then the skid when it meets nothing
  {
    const brain: Brain = { state: "windup", timer: 0, attack: "charge", phase: 1, stunKind: null };
    const anim = newBossAnim();
    const aim = runState(brain, anim, windupTime("charge", 1));
    check(
      aim.every((f) => f.clip === "charge_crouch"),
      "the charge's aim and lock are the crouch",
    );
    const looping = aim.filter((f, i) => i * DT > CLIP_INFO.charge_crouch.dur);
    check(
      looping.every((f) => f.u >= BOSS_BEATS.crouchLoop - 1e-6),
      "past the drop he paws in the loop",
    );
    brain.state = "active";
    check(runState(brain, anim, 1.1)[0].clip === "charge", "the run");
    brain.state = "recover";
    const skid = runState(brain, anim, BOSS.charge.recover);
    check(skid[0].clip === "skid" && skid[0].u < 0.05, "a missed charge skids");
    check(skid.at(-1)!.clip === null, "and he gets up before the recovery ends");
  }
  // into something solid: the thunk recoil, then the dizzy loop from its first frame
  {
    const brain: Brain = { state: "stunned", timer: 0, attack: "charge", phase: 1, stunKind: "charge" };
    const anim = newBossAnim();
    const frames = runState(brain, anim, BOSS.chargeStun);
    check(frames[0].clip === "stun_thunk", "the thunk opens the stun");
    const first = frames.findIndex((f) => f.clip === "stunned");
    check(first > 0 && frames[first].u < 0.05, "the loop picks up where the thunk ends");
    check(near(first * DT, CLIP_INFO.stun_thunk.dur, DT * 1.5), "at the thunk's own length");
    smooth(frames, check, "thunk");
  }
  // a poise break: the stagger clip is the stagger window
  {
    check(near(CLIP_INFO.stagger.dur, BOSS.staggerTime, 1e-6), "the stagger clip is as long as the stagger");
    const brain: Brain = { state: "stunned", timer: 0, attack: "swipe", phase: 1, stunKind: "stagger" };
    const frames = runState(brain, newBossAnim(), BOSS.staggerTime);
    check(
      frames.every((f) => f.clip === "stagger"),
      "the stagger plays its whole window",
    );
    check(near(frames.at(-1)!.u, 1, 0.02), "and ends as he recovers");
  }
  // the phase changes: the roar; phase 2 then radios, inside the roar and with the walkie out mid-call
  for (const phase of [1, 2, 3] as const) {
    const brain: Brain = { state: "roar", timer: 0, attack: "swipe", phase, stunKind: null };
    const total = phase === 1 ? BOSS.introTime : BOSS.roarTime;
    const anim = newBossAnim();
    const frames = runState(brain, anim, total);
    check(frames[0].clip === "roar", `phase ${phase}: he roars`);
    check(frames.at(-1)!.clip === null, `phase ${phase}: and is back on his feet before he attacks`);
    // phase 3: the arms are flung wide (the roar clip's 0.68) when the plates burst off, and still wide just after
    if (phase === 3) {
      const at = Math.round(1.5 / DT);
      check(frames[at].clip === "roar" && frames[at].u >= 0.68, "phase 3: arms wide as the plates come off");
    }
    const radio = frames.filter((f) => f.clip === "radio");
    check(phase === 2 ? radio.length * DT >= CLIP_INFO.radio.dur - DT * 2 : radio.length === 0, `phase ${phase} radio`);
    if (phase === 2) check(radio.some(walkieShown) && !walkieShown(radio[0]), "the walkie comes out mid-call");
    smooth(frames, check, `roar p${phase}`);
  }
  // the KO: defeat_boss over its length; the ledger falls out once he is on his back
  {
    const anim = newBossAnim();
    check(bossDownClip(anim, 0).clip === "defeat_boss", "the KO plays the boss's fall");
    check(!ledgerOut(bossDownClip(anim, 0.5)) && ledgerOut(bossDownClip(anim, 1.1)), "the ledger drops late");
  }
  // the real brain: the first swipe after the intro shows its clip on the frame the wind-up starts, and the
  // swipe clip's contact frame on the frame the attack event fires
  {
    const brain = createBossBrain({ x: 0, z: 0 });
    const anim = newBossAnim();
    const v = {
      hp: BOSS.hp,
      position: { x: 0, z: 0 },
      target: { x: 0, z: 2 },
      visible: true,
      onScreen: true,
      alive: true,
      inYard: true,
    };
    let started = -1;
    let hitAt = -1;
    const clips: BossClip[] = [];
    for (let i = 0; i < 60 * 9 && hitAt < 0; i++) {
      const events: BossEvent[] = stepBoss(brain, v, DT);
      const c = { ...bossClip(anim, brain) };
      clips.push(c);
      if (started < 0 && events.some((e) => e.type === "windup")) started = i;
      if (events.some((e) => e.type === "attack")) hitAt = i;
    }
    check(started > 0 && clips[started].clip === "swipe_windup", "the brain's wind-up frame shows the wind-up clip");
    check(hitAt > started && clips[hitAt].clip === "swipe", "the brain's hit frame shows the swipe");
    check(near(clips[hitAt].u, BOSS_BEATS.swipeContact, 0.03), "with the fist on his centre line");
  }
}
