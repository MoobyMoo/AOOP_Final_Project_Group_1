// Rolling Double or Nothing at the Fence's counter (code-health D, split from home/econ-ui.ts): the coin and the
// wheel in 3D at his window (fence-roll.ts) with the camera's close shot, or the 2D wheel when his window isn't
// built, in slow motion unless the player asks for reduced motion.
import { G } from "../core/state";
import { sfx } from "../core/audio";
import { oddsLabel, type Game } from "../core/gamble";
import { portrait } from "../story/portrait";
import { npcReact } from "../story/vault";
import * as THREE from "three";
import { coinRoll, wheelRoll, restCoin, type FenceRig } from "./fence-roll";
import { host, reduced } from "./econ-host";

/** the result overlay on screen now, and how it closes (Esc and B: its back step, registered by home/econ-ui.ts) */
export let overlayClose: (() => void) | null = null;
/** E, Enter or Space closes a result overlay (a roll, a lockbox); Esc and B do through ui/backout.ts. The press is
 *  spent here: Input.consume keeps the game from reading the same E as "close the slip" on its next step, so one
 *  press does one thing. Returns the remover */
export function closeKeys(close: () => void) {
  const key = (e: KeyboardEvent) => {
    if (!["e", "enter", " "].includes(e.key.toLowerCase())) return;
    e.stopPropagation();
    e.preventDefault();
    G.input.consume(e.code);
    close();
  };
  addEventListener("keydown", key, true);
  overlayClose = close;
  return () => {
    removeEventListener("keydown", key, true);
    if (overlayClose === close) overlayClose = null;
  };
}
function showRollOutcome(out: HTMLElement, fence: HTMLElement, won: boolean, label: string) {
  out.hidden = false;
  out.className = `out ${won ? "won" : "lost"}`;
  out.innerHTML = `${label}${label.endsWith("!") ? "" : "."} ${won ? "You win!" : "The Fence wins."}`;
  fence.classList.remove("sweat");
  fence.classList.add(won ? "sulk" : "grin");
}
// ---------------------------------------------------------------- the roll at the Fence's counter (3D)
/** The slip steps aside, the camera eases down to the counter, the real coin flips or the real wheel spins (home/
 *  fence-roll.ts, the outcome already decided), a caption plate carries the call, the odds and the sweating Fence, then
 *  the camera eases back to the slip and its stamp. Reduced motion: no easing, no spin; the result pose at once. */
export let rolling: { rig: FenceRig; game: Game; phase: string } | null = null;
/** the coin shot: distance, pitch (degrees) and yaw off the window's front (radians) */
export const COIN_SHOT = { dist: 6.0, pitch: 24, yaw: -0.3 };
export function playRoll3d(
  rig: FenceRig,
  game: Game,
  pick: string,
  side: string,
  pocket: number | undefined,
  won: boolean,
  outcome: () => void,
  done: () => void,
) {
  const cam = host!.cam,
    rm = reduced(),
    slip = document.querySelector<HTMLElement>("#ui > .panel.result");
  const label =
    game === "coin"
      ? side === "edge"
        ? "On its edge!"
        : side === "heads"
          ? "Heads"
          : "Tails"
      : side[0].toUpperCase() + side.slice(1);
  slip?.classList.add("rolling");
  const el = overlay(
    "roll3d",
    `<div class="cap3"><div class="fence3 sweat">${fenceFace()}<i class="d1"></i><i class="d2"></i><i class="d3"></i></div>
    <div><p class="call">You called <b>${pick}</b> · ${oddsLabel(game)}</p><p class="out" hidden></p></div></div>`,
  );
  const out = el.querySelector<HTMLElement>(".out")!,
    fence = el.querySelector<HTMLElement>(".fence3")!;
  // the camera's horizontal direction (home/bunker.ts: the game camera's yaw at rest): the wheel stops with the pocket
  // facing it
  const yaw = G.stage.cam.yaw,
    wpos = rig.wheel.getWorldPosition(new THREE.Vector3()),
    toward = wpos.clone().add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
  restCoin(rig);
  const roll = game === "coin" ? coinRoll(rig, side) : wheelRoll(rig, wheelSlot(side, pocket), toward);
  // the coin from the front of the window, pulled back so the Fence is in it; the wheel from the vault's own angle
  cam.focus.copy(roll.focus());
  cam.dist = game === "coin" ? COIN_SHOT.dist : 2.6;
  cam.pitch = game === "coin" ? COIN_SHOT.pitch : 52;
  cam.yaw = game === "coin" ? (host!.fence()?.rotation.y ?? 0) + COIN_SHOT.yaw : null;
  const react = (up: number, act: "none" | "wince" | "cheer" = "none", t = 0) => {
    if (game === "coin") npcReact.fence = { up, act, t };
  };
  react(0);
  rolling = { rig, game, phase: "in" };
  const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const tween = (secs: number, f: (k: number) => void, then: () => void) => {
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 1000 / secs);
      f(k);
      if (k < 1) requestAnimationFrame(tick);
      else then();
    };
    requestAnimationFrame(tick);
  };
  const reveal = () => {
    showRollOutcome(out, fence, won, label);
    rolling!.phase = "result";
    outcome();
    // the Fence reacts: winces when you win, hops and throws his head back when he does (reduced motion: a held look)
    if (game === "coin" && rm) react(won ? -0.3 : 0.6);
    else if (game === "coin") {
      const t0 = performance.now(),
        act = won ? "wince" : "cheer";
      const tick = () => {
        if (!npcReact.fence) return;
        react(0, act, (performance.now() - t0) / 1000);
        requestAnimationFrame(tick);
      };
      tick();
    }
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      offKeys();
      rolling!.phase = "out";
      const finish = () => {
        restCoin(rig);
        cam.w = 0;
        cam.yaw = null;
        delete npcReact.fence;
        el.remove();
        slip?.classList.remove("rolling");
        rolling = null;
        done();
      };
      if (rm) finish();
      else
        tween(
          0.75,
          (k) => {
            cam.w = 1 - ease(k);
          },
          finish,
        );
    };
    el.addEventListener("click", leave);
    const offKeys = closeKeys(leave);
    setTimeout(leave, rm ? 1500 : 2200);
  };
  if (rm) {
    cam.w = 1;
    roll.step(roll.duration);
    sfx(game === "coin" ? "coinLand" : "pop");
    rolling.phase = "result";
    reveal();
    return;
  }
  tween(
    0.8,
    (k) => {
      cam.w = ease(k);
    },
    () => {
      rolling!.phase = "roll";
      // the spin take carries the ball's ticks and its drop at 3.0 s
      sfx(game === "coin" ? "coinFlip" : "rouletteSpin");
      const t0 = performance.now();
      let landed = false;
      const tick = () => {
        const t = Math.min(roll.duration, (performance.now() - t0) / 1000);
        roll.step(t);
        // he watches it go up
        if (game === "coin") react(THREE.MathUtils.clamp((rig.coin.position.y - rig.rest.pos.y) / 0.45, 0, 1));
        if (!landed && t >= roll.land) {
          landed = true;
          if (game === "coin") sfx("coinLand");
        }
        if (t < roll.duration) requestAnimationFrame(tick);
        else reveal();
      };
      requestAnimationFrame(tick);
    },
  );
}
// --------------------------------------------- the roll animation (over the slip; the fallback with no Fence's window)
export function overlay(cls: string, html: string) {
  const el = document.createElement("div");
  el.className = `ov3 ${cls}${reduced() ? " rm" : ""}`;
  el.innerHTML = html;
  document.getElementById("ui")!.appendChild(el);
  return el;
}
const fenceFace = () => {
  const url = portrait("fence");
  return url ? `<img src="${url}" alt="The Fence">` : `<span class="emo">🦝</span>`;
};
const WHEEL_ORDER = (() => {
  const out: string[] = [];
  for (let i = 0; i < 37; i++) out.push(i === 0 ? "green" : i % 2 ? "red" : "black");
  return out;
})();
function wheelSvg() {
  const R = 120,
    n = 37,
    seg = (2 * Math.PI) / n;
  let paths = "";
  for (let i = 0; i < n; i++) {
    const a0 = i * seg - seg / 2 - Math.PI / 2,
      a1 = a0 + seg,
      x0 = R * Math.cos(a0),
      y0 = R * Math.sin(a0),
      x1 = R * Math.cos(a1),
      y1 = R * Math.sin(a1);
    paths += `<path d="M0 0L${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}Z" fill="${{ green: "#2f9a52", red: "#c8392a", black: "#24222a" }[WHEEL_ORDER[i]]}" stroke="#c29a5b" stroke-width="1"/>`;
  }
  return `<svg class="wheel" viewBox="-130 -130 260 260" aria-hidden="true"><g class="spin">${paths}<circle r="44" fill="#3a2a22" stroke="#c29a5b" stroke-width="3"/><circle r="10" fill="#e2bf82"/></g></svg><div class="ball" aria-hidden="true"></div>`;
}
/** which visual pocket shows the result: 0 is green; red results land on odd slots, black on even ones */
const wheelSlot = (side: string, pocket = 0) =>
  side === "green"
    ? 0
    : side === "red"
      ? 2 * Math.max(1, Math.min(18, pocket)) - 1
      : 2 * Math.max(1, Math.min(18, pocket - 18));
export function playRoll(
  game: Game,
  pick: string,
  side: string,
  pocket: number | undefined,
  won: boolean,
  done: () => void,
) {
  const label =
    game === "coin"
      ? side === "edge"
        ? "On its edge!"
        : side === "heads"
          ? "Heads"
          : "Tails"
      : side[0].toUpperCase() + side.slice(1);
  const el = overlay(
    "roll3",
    `<div class="rbox"><div class="fence3 sweat">${fenceFace()}<i class="d1"></i><i class="d2"></i><i class="d3"></i></div>
    <div class="stage3">${game === "coin" ? `<div class="coin3"><div class="face h">🍌</div><div class="face t">🏦</div><div class="rim"></div></div>` : wheelSvg()}</div>
    <p class="call">You called <b>${pick}</b> · ${oddsLabel(game)}</p><p class="out" hidden></p></div>`,
  );
  const out = el.querySelector<HTMLElement>(".out")!,
    fence = el.querySelector<HTMLElement>(".fence3")!;
  const finish = () => {
    showRollOutcome(out, fence, won, label);
    const close = () => {
      el.remove();
      offKeys();
      done();
    };
    el.addEventListener("click", close);
    const offKeys = closeKeys(close);
    setTimeout(close, reduced() ? 1600 : 2600);
  };
  if (reduced()) {
    // no spin, no slow motion: the result after a short beat
    if (game === "coin")
      el.querySelector<HTMLElement>(".coin3")!.style.transform =
        side === "tails" ? "rotateX(180deg)" : side === "edge" ? "rotateX(90deg)" : "none";
    else {
      const slot = wheelSlot(side, pocket);
      el.querySelector<SVGGElement>(".spin")!.style.transform = `rotate(${(-slot * 360) / 37}deg)`;
    }
    setTimeout(finish, 350);
    return;
  }
  // slow motion: fast at first, then a long ease-out over the last second and a half (the Fence sweats)
  const T = 3.4,
    t0 = performance.now();
  const coin = el.querySelector<HTMLElement>(".coin3"),
    spin = el.querySelector<SVGGElement>(".spin");
  const endCoin = 360 * 7 + (side === "tails" ? 180 : side === "edge" ? 90 : 0);
  const endWheel = 360 * 4 - wheelSlot(side, pocket) * (360 / 37);
  sfx(game === "coin" ? "coinFlip" : "rouletteSpin"); // the spin take carries the ball's slowing ticks and the drop
  const ease = (k: number) => 1 - Math.pow(1 - k, 4);
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 1000 / T),
      e = ease(k);
    if (coin) {
      coin.style.transform = `translateY(${(-Math.sin(Math.min(1, k * 1.25) * Math.PI) * 70).toFixed(1)}px) rotateX(${(endCoin * e).toFixed(1)}deg)`;
    }
    if (spin) {
      const ang = endWheel * e;
      spin.style.transform = `rotate(${ang.toFixed(2)}deg)`;
    }
    if (k < 1) requestAnimationFrame(step);
    else {
      if (game === "coin") sfx("coinLand");
      finish();
    }
  };
  requestAnimationFrame(step);
}
