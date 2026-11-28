// The economy in the vault (Progression v0.2): the title chip and the market board on the vault HUD, the factory
// line panel (input/output card, tray, upgrades), Sal's wager rows, the Fence's lockbox counter with its reveal, the
// Double or Nothing section on the payout slip with its coin and wheel, and the Performance Review plate on a
// promotion. Rules live in core/wallet.ts, core/gamble.ts, home/factory.ts, loot/lockbox.ts and loot/market.ts; this
// file is DOM only. Buttons use data-econ (one delegated listener), so a section can re-render in place.
//
// Motion: the coin and the wheel play in slow motion and the lockbox shakes before it pops, unless the player asks for
// reduced motion (prefers-reduced-motion), which shows the result at once with a short fade. Nothing auto-repeats.
// Sounds (ElevenLabs, research/audio/QUEUE.md): coinFlip / coinLand, rouletteSpin (one take with the ball's slowing
// ticks and the drop), stingWin / stingLose (the sad trombone), lockboxOpen, and stingReview for the promotion.
import { countItems } from "../loot/stacks";
import "./econ.css";
import { G } from "../core/state";
import { save } from "../core/save";
import { sfx } from "../core/audio";
import { sting } from "../core/music";
import { iconHtml } from "../ui/itemicon";
import { TITLES, titleName } from "../core/networth";
import { econ, lifetime, markReviewed, pendingReview, title } from "../core/wallet";
import { CATALOG, has } from "./facilities";
import { reservedFor } from "../core/needs";
import { LINES, collectLine, isLine, lineState, toggleLine, upgradeLine } from "./factory";
import { arrived, unlocked } from "../core/quests";
import { WAGERS, STAKES, cancelWager, payoutFor, placeWager, wagerOf, winChance, type Game } from "../core/gamble";
import { LOCKBOXES } from "../loot/lockbox";
import { marketMovers } from "../loot/market";
import { claimDelivery } from "../core/settlement";
import { npcReact } from "../story/vault";
import * as THREE from "three";
import { fenceRig, coinRoll, wheelRoll, restCoin, coinFace, ballColour, pocketColours } from "./fence-roll";
import { esc, fmt, forced, host } from "./econ-host";
import { COIN_SHOT, overlayClose, rolling } from "./econ-roll";
import { registerBack } from "../ui/backout";
import { don, rerenderDon, rollNow } from "./econ-don";
import { openBox } from "./econ-fence";

// ---------------------------------------------------------------- vault HUD: title chip and market board
export function titleChipHtml() {
  // the chip changes with the Performance Review, not before it (the review is the reveal)
  const t = Math.min(title(G.save), G.save.econ?.reviewed ?? 0),
    next = TITLES[t + 1],
    due = title(G.save) > t;
  return `<span class="home-title" title="Net worth: lifetime bananas earned">${esc(titleName(t))}<small class="num">🍌 ${fmt(lifetime(G.save))}${due ? " · review due" : next ? ` / ${fmt(next.at)}` : ""}</small></span>`;
}
/** the market board on the vault HUD, once it's built (a Market Board facility: the Fence's job pays its blueprint) */
export function marketBoardHtml() {
  if (!has(G.save, "market")) return "";
  const movers = marketMovers(G.save);
  if (!movers.length) return "";
  return `<div class="mkt3"><i class="brk tl"></i><i class="brk br"></i><header><b>Black market</b><span>today's movers</span></header>${movers
    .map((m) => {
      const pct = Math.round((m.factor - 1) * 100),
        up = pct > 0;
      return `<div class="mrow ${up ? "up" : "down"}"><span class="mi">${iconHtml(m.id, 22)}</span><span class="mn">${esc(m.name)}</span><span class="mp num">🍌 ${m.price}</span><span class="md num">${up ? "▲" : "▼"} ${Math.abs(pct)}%</span></div>`;
    })
    .join("")}<footer>Prices move after every raid. Hold loot and sell high.</footer></div>`;
}

// ---------------------------------------------------------------- Sal's wagers (rows under his jobs)
export function wagerRowsHtml() {
  const sv = G.save;
  if (!arrived(sv, "sal")) return "";
  const w = econ(sv).wager,
    def = w && wagerOf(w.id),
    last = econ(sv).lastWager;
  const lastLine =
    last && last.raid === sv.settlements?.at(-1)?.id
      ? `<p class="wg3-last ${last.won ? "won" : "lost"}">Last raid: ${last.won ? `you called ${esc(wagerOf(last.id)?.short ?? "it")}. Paid 🍌 ${last.paid}.` : `${esc(wagerOf(last.id)?.short ?? "the bet")} didn't happen. Sal kept 🍌 ${last.stake}.`}</p>`
      : "";
  const riding =
    w && def
      ? `<div class="wg3-on"><b>On the books: 🍌 ${w.stake} on ${esc(def.short)}</b><small>Pays 🍌 ${payoutFor(def, w.stake)} if it happens. ${w.state === "placed" ? "The stake leaves your wallet when the pod launches." : "Riding on this raid."}</small>${w.state === "placed" ? `<button class="act ghost" data-econ="wager:cancel">Call it off</button>` : ""}</div>`
      : "";
  return `<h4>Sal's book <span class="q3-dim">Lost if bonked</span></h4>${lastLine}${riding}<div class="rows wg3">${WAGERS.filter(
    (d) => !d.unlock || unlocked(sv, d.unlock),
  )
    .map(
      (d) =>
        `<div class="row"><b>${esc(d.text)}</b><small>Pays ${d.odds}×</small><span class="wg3-st"><i class="wg3-verb">Bet</i>${STAKES.map((s) => `<button class="act${w?.id === d.id && w.stake === s ? " on" : ""}" data-econ="wager:${d.id}:${s}" aria-label="Bet ${s} bananas" ${sv.money < s || w?.state === "riding" ? "disabled" : ""}>🍌 ${s}</button>`).join("")}</span></div>`,
    )
    .join("")}</div>`;
}
/** the stash items held back from a sale */
export const keptBack = (sv = G.save) => reservedFor(sv, ["quest", "plan"], sv.reserved);

// ---------------------------------------------------------------- the Performance Review
/** a promotion waiting: show the plate once (called by the vault when no panel is open) */
export function maybeReview(): boolean {
  const t = pendingReview(G.save);
  if (t < 0 || !host) return false;
  markReviewed(G.save);
  save(G.save);
  if (G.bot) return false; // the pacing bot gets promoted quietly
  const unlocks = [
    ...CATALOG.filter((f) => f.netWorth === t).map((f) => f.name),
    ...LINES.flatMap((l) =>
      l.upgradeTitle.map((need, i) => (need === t ? `${CATALOG.find((f) => f.id === l.id)!.name} tier ${i + 2}` : "")),
    ).filter(Boolean),
  ];
  host.showPanel(
    `<header><h2>Performance Review</h2><small>Banana Bank Ltd. · Human Resources</small></header>
    <div class="perf3"><p class="pre">Effective immediately, the Monkey Businessman is promoted to</p><div class="ptitle">${esc(titleName(t))}</div><span class="pstamp">Promoted</span>
    <p class="pquote">"${esc(TITLES[t].blurb)}"</p><div class="stats"><div class="stat"><b class="num">🍌 ${fmt(lifetime(G.save))}</b><span>net worth</span></div><div class="stat"><b>${t + 1} of ${TITLES.length}</b><span>on the rich list</span></div>${TITLES[t + 1] ? `<div class="stat"><b class="num">🍌 ${fmt(TITLES[t + 1].at)}</b><span>for ${esc(TITLES[t + 1].name)}</span></div>` : ""}</div>
    ${unlocks.length ? `<h4>New on the blueprint desk</h4><ul class="punl">${unlocks.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : ""}</div>
    <div class="actions"><button data-econ="review:close">Back to work</button></div>`,
    "review",
  );
  sting("stingReview");
  sfx("cash");
  G.stage.trauma = 0.15;
  const chip = document.querySelector(".home-title");
  if (chip) chip.outerHTML = titleChipHtml();
  return true;
}

// ---------------------------------------------------------------- actions (one delegated listener)
function act(a: string) {
  const sv = G.save,
    [k, verb, arg] = a.split(":");
  if (k === "review") {
    host?.closePanel();
    sfx("ui");
    return;
  }
  if (k === "line" && isLine(arg)) {
    if (verb === "collect") {
      const got = collectLine(sv, arg, claimDelivery);
      const units = countItems(got.items);
      save(sv);
      host?.money();
      sfx(got.cash ? "cash" : "pick");
      const goods = units ? `${units} item${units > 1 ? "s" : ""}` : "";
      const cash = got.cash ? ` 🍌 ${got.cash}` : "";
      const rounds = got.rounds ? ` ${got.rounds} rounds` : "";
      host?.float(`Collected ${goods}${cash}${rounds}`.trim(), arg, "#ffd84a");
    } else if (verb === "up") {
      if (upgradeLine(sv, arg)) {
        save(sv);
        sfx("buy");
        host?.money();
        host?.float(`Tier ${lineState(sv, arg).tier}!`, arg, "#fff3c4");
      } else sfx("nope");
    } else if (verb === "pause") {
      toggleLine(sv, arg);
      save(sv);
      sfx("ui");
    }
    host?.refresh();
    host?.reopen("line", sv.base.items.find((i) => i.def === arg)?.uid);
    return;
  }
  if (k === "wager") {
    if (verb === "cancel") {
      cancelWager(sv);
      save(sv);
      sfx("ui");
    } else {
      const r = placeWager(sv, verb, Number(arg));
      if (r.ok) {
        save(sv);
        sfx("buy");
        host?.float(`Sal: "${wagerOf(verb)!.odds} to 1. You're on."`, "sal", "#fff3c4");
      } else {
        sfx("nope");
        host?.float(r.reason, "sal", "#ffb648");
      }
    }
    host?.reopen("sal");
    return;
  }
  if (k === "box") {
    openBox(a.slice(4));
    return;
  }
  if (k === "don" && don) {
    if (verb === "game") {
      don.game = arg as Game;
      don.pick = arg === "coin" ? "heads" : "red";
      sfx("ui");
    } else if (verb === "pick") {
      don.pick = arg;
      sfx("ui");
    } else if (verb === "stake") {
      don.frac = Number(arg);
      sfx("ui");
    } else if (verb === "roll") {
      rollNow();
      return;
    } else if (verb === "skip") {
      const el = document.querySelector<HTMLElement>(".don3");
      if (el)
        el.innerHTML = `<div class="dhead"><b>Double or Nothing</b><span>with the Fence</span></div><p class="dsub">"Suit yourself. The table's open after every raid."</p>`;
      sfx("ui");
      return;
    }
    rerenderDon();
    return;
  }
}
/** tests and captures (?dev): force the next draws, read the odds */
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("dev"))
  (globalThis as unknown as { __econ: object }).__econ = {
    force: (...u: number[]) => {
      forced.splice(0, forced.length, ...u);
    },
    winChance,
    LOCKBOXES,
    WAGERS,
    /** capture aid: hold the counter shot at time t of a coin or wheel roll landing on `side` (no roll, no ledger);
     *  null clears */
    preview: (game: Game | null, side = "heads", t = 0, act: "none" | "wince" | "cheer" = "none", actT = 0) => {
      const rig = host && fenceRig(host.fence());
      if (!rig || !host) return false;
      const cam = host.cam;
      if (!game) {
        restCoin(rig);
        cam.w = 0;
        cam.yaw = null;
        delete npcReact.fence;
        document.querySelector<HTMLElement>("#ui > .panel")?.classList.remove("rolling");
        return true;
      }
      const yaw = G.stage.cam.yaw,
        wpos = rig.wheel.getWorldPosition(new THREE.Vector3());
      restCoin(rig);
      const roll =
        game === "coin"
          ? coinRoll(rig, side)
          : wheelRoll(
              rig,
              side === "red" ? 11 : side === "black" ? 12 : 0,
              wpos.clone().add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))),
            );
      roll.step(Math.min(t, roll.duration));
      cam.focus.copy(roll.focus());
      cam.w = 1;
      cam.dist = game === "coin" ? COIN_SHOT.dist : 2.6;
      cam.pitch = game === "coin" ? COIN_SHOT.pitch : 52;
      cam.yaw = game === "coin" ? (host.fence()?.rotation.y ?? 0) + COIN_SHOT.yaw : null;
      if (game === "coin")
        npcReact.fence = {
          up: act === "none" ? THREE.MathUtils.clamp((rig.coin.position.y - rig.rest.pos.y) / 0.45, 0, 1) : 0,
          act,
          t: actT,
        };
      return true;
    },
    /** test aid: frame the coin shot (distance, pitch in degrees, yaw off the window's front) */
    coinShot: (o: Partial<typeof COIN_SHOT>) => Object.assign(COIN_SHOT, o),
    /** the 3D roll's state: its phase, and what the props show (the coin's face up, the colour under the ball) */
    pockets: () => {
      const r = host && fenceRig(host.fence());
      return r ? pocketColours(r) : null;
    },
    roll: () => {
      const r = rolling ?? (host ? { rig: fenceRig(host.fence()), game: null, phase: "idle" } : null);
      return r?.rig
        ? { phase: r.phase, game: r.game, face: coinFace(r.rig), colour: ballColour(r.rig), camW: host!.cam.w }
        : null;
    },
  };

/** Clicks on any [data-econ] button in the vault go to act(). Called once by main.ts at boot, in its fixed order (it
 *  used to run when this module loaded) */
export function initEconClicks() {
  registerBack(
    "overlay",
    () => !!overlayClose,
    () => overlayClose?.(),
  );
  addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-econ]");
    if (!b || (b as HTMLButtonElement).disabled || G.scene !== "bunker") return;
    ev.stopPropagation();
    act(b.dataset.econ!);
  });
}
