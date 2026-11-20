// The foreman's clip plan (ai/bossanim.ts), run from boss.test.ts (npm run test:boss). Holds the clips to the fight's
// tuned timings: every wind-up shows its clip from the first frame to the hit, the strike's contact frame lands on the
// hit, stuns and the roar fit their windows, and nothing jumps between frames.
import { BOSS } from "./bossdata";
import { createBossBrain, stepBoss, windupTime, type BossBrain, type BossEvent } from "./boss";
import { BOSS_ANIM, bossClip, bossDownClip, newBossAnim, walkieShown, ledgerOut, STRIKE_LEAD } from "./bossanim";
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
  // every wind-up: its clip from the first frame, the strike's contact on the hit, in every phase
  for (const attack of ["swipe", "toss"] as const) {
    for (const phase of [1, 2, 3] as const) {
      const brain: Brain = { state: "windup", timer: 0, attack, phase, stunKind: null };
      const anim = newBossAnim();
      const total = windupTime(attack, phase);
      const frames = runState(brain, anim, total);
      const windClip = attack === "swipe" ? "swipe_windup" : "toss_windup";
      check(frames[0].clip === windClip && frames[0].u === 0, `${attack} p${phase}: the wind-up clip opens the tell`);
      check(
        frames.every((f) => f.clip !== null),
        `${attack} p${phase}: a clip on every frame of the wind-up`,
      );
      const shown = frames.filter((f) => f.clip === windClip).length * DT;
      check(shown >= total - STRIKE_LEAD[attack] - DT * 1.5, `${attack} p${phase}: the wind-up pose holds to the lead`);
      check(CLIP_INFO[windClip].dur / (total - STRIKE_LEAD[attack]) <= 2, `${attack} p${phase}: under 2x speed`);
      // the hit: the brain leaves the wind-up; the strike plays on through the recovery
      brain.state = "recover";
      const after = runState(brain, anim, BOSS[attack].recover);
      const strike = attack === "swipe" ? "swipe" : "toss";
      const beat = attack === "swipe" ? BOSS_BEATS.swipeContact : BOSS_BEATS.tossRelease;
      check(after[0].clip === strike && near(after[0].u, beat, 0.03), `${attack} p${phase}: contact on the hit frame`);
      check(after.at(-1)!.clip === null, `${attack} p${phase}: back to the walk by the end of the recovery`);
      smooth([...frames, ...after], check, `${attack} p${phase}`);
    }
  }
  // the pound keeps the old rear and never reaches the slam clip's one-frame hand flip (u 0.53)
  {
    const brain: Brain = { state: "windup", timer: 0, attack: "slam", phase: 1, stunKind: null };
    const anim = newBossAnim();
    const frames = runState(brain, anim, windupTime("slam", 1));
    brain.state = "recover";
    frames.push(...runState(brain, anim, BOSS.slam.recover));
    check(
      frames.every((f) => f.clip !== "slam" || f.u >= 0.6),
      "the pound's follow-through skips the hand flip",
    );
    check(frames.some((f) => f.clip === "windup") && frames.some((f) => f.clip === "slam"), "the pound plays");
  }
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
    if (phase !== 3) check(frames.at(-1)!.clip === null, `phase ${phase}: and is back on his feet before he attacks`);
    if (phase === 3) {
      // no idle after the drum burst: he paws in the crouch loop from the roar's release to the end of the window,
      // then the charge picks the loop up where it is (no drop from standing again)
      const after = frames.filter((f, i) => i * DT >= BOSS_ANIM.roar.rageRelease + CLIP_INFO.charge_crouch.dur);
      check(
        after.length > 0 && after.every((f) => f.clip === "charge_crouch" && f.u >= BOSS_BEATS.crouchLoop - 1e-6),
        "phase 3: he paws in the crouch loop to the end of the roar",
      );
      const last = frames.at(-1)!;
      brain.state = "chase";
      const chase = runState(brain, anim, 0, DT);
      brain.state = "windup";
      brain.attack = "charge";
      const aim = runState(brain, anim, windupTime("charge", 3));
      const joined = [last, ...chase, ...aim];
      check(
        joined.every((f) => f.clip === "charge_crouch"),
        "phase 3: from the roar to the charge, still crouched",
      );
      check(
        aim.every((f) => f.u >= BOSS_BEATS.crouchLoop - 1e-6),
        "phase 3: the charge's aim never stands him up",
      );
      smooth(joined, check, "roar p3 into the charge");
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
