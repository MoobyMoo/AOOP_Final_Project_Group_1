// Bot hook: builds a BotView from game state, asks the bot (Sol's core/bot.ts once merged; a tiny built-in driver
// until then) for a BotInput, and turns it into an Intent. Also drives the home loop through the bunker API.
import { roundsAtHome } from "../loot/rounds-home";
import { countItems } from "../loot/stacks";
import { G, type Enemy, type Player } from "./state";
import type { Intent } from "./input";
import { gunOf, GUNS } from "../combat/guns";
import { drawing } from "../combat/arsenal";
import type { BotObservation, TestBotInput } from "./bot-state";
import { botTelemetry } from "./bot";
import { BOT_POLICY, botResupply } from "./bot-policy";
import { packPreparedAmmo } from "./bot-deploy";
import { recoveryPosition } from "./bot-nav";
import { los, areaAt, state as gridState } from "../world/grid";
import { collide } from "../world/grid-collide";
import { path } from "../world/grid-path";
import { walkable, gates } from "../world/grid-core";
import { standHeight } from "../world/terrain-height";
import { DEMO } from "../world/map/grove";
import { PLAYER, HEALS, MED_HEALS } from "../combat/weapons";
import { foodForDeficit, preparationFood, nextConsumable } from "./consumables";
import { cancelReload } from "../combat/reload";
import { healingValue } from "../loot/bot-priority";
import { exitStatus, portalMarks } from "../world/props";
import { exits } from "../world/props-live";
import { itemType } from "../loot/instances";
import { homeApi } from "../home/bunker";
import { PRICES } from "../home/station-shop";
import { stations } from "../home/bunker-state";
import { containerType, packValue, currentSearch, setBotHealingReserve, setBotPlanNeeds } from "../loot/raidloot";
import { worth } from "../loot/loot-search";
import { shortfall } from "./needs";
import { SLOTS, equipDef } from "../loot/equipment";
import { betterEquipment, equipFromLocker, equipFromPack, repair, sellEquip } from "../loot/equipment-actions";
import { build, canBuild, has, togglePin, type FacilityId } from "../home/facilities";
import { defOf, findSpot } from "../home/facilities-place";
import { save } from "./save";
import { isBoss, brainOf, bossOpen } from "../ai/boss";
import { playerGap } from "../ai/enemies";
import { isHired } from "../ai/bosshired";
import { bossThreats, hiredLeaving } from "../ai/bossfight";
import { FAUNA } from "../ai/fauna-hostile";
import { headCenter } from "../combat/headshot";
import * as THREE from "three";
import { localPlayer } from "./players";
const headTmp = new THREE.Vector3();
const aimTmp = new THREE.Vector3();
const BEAST_THREAT = ["windup", "charge", "bite"];
const WINDUP_STATES = ["windup", "aim", "charge", "gunwind", "cutlass"];
/** the bot sees standing enemies; wildlife only while it is winding up, charging or biting */
const botSees = (e: Enemy) => !e.down && (!e.fauna || BEAST_THREAT.includes(e.state));
function botEnemy(e: Enemy) {
  const boss = isBoss(e);
  const gun = e.armed && !e.armed.melee ? e.armed.gun : undefined;
  return {
    id: e.id,
    kind: e.kind,
    x: e.p.x,
    z: e.p.z,
    state: e.state,
    hp: e.hp,
    boss,
    escort: e.group === "plantation-boss" && !boss,
    armed: !!gun,
    hiredGun: isHired(e),
    offDuty: hiredLeaving(e),
    elite: e.armed?.faction === "hired",
    gunRange: gun ? GUNS[gun].range : undefined,
    windup: WINDUP_STATES.includes(e.state),
    awake: e.state !== "sleep" && e.state !== "patrol",
    ...(boss ? bossExtras(e) : {}),
  };
}
/** the foreman's head height (the bot aims there: the plates cover his body) and whether he is open */
function bossExtras(e: Enemy) {
  headCenter(e, headTmp);
  const brain = brainOf(e);
  const open = !!brain && bossOpen(brain);
  const resting = brain && ["notice", "roar", "recover", "stunned"].includes(brain.state);
  return { headY: headTmp.y, open, phase: brain?.phase, wakeIn: resting ? brain.timer : undefined };
}

type Bot = { tick(v: BotObservation, dt: number): TestBotInput; events: object[] };
/** the bot builds like a sensible player (research/look/vault/PROGRESSION.md): it pins the next of these, so "Sell
 *  everything" keeps that plan's materials, and builds it once it has the bananas and the materials */
const BOT_BUILDS: readonly FacilityId[] = ["bench", "shelf"];
function botPlan() {
  const next = BOT_BUILDS.find((id) => !has(G.save, id));
  if (next && G.save.base.pin !== next) togglePin(G.save, next);
}
function botBuild() {
  const id = G.save.base.pin,
    def = id ? defOf(id) : undefined;
  if (!def || !canBuild(G.save, def.id).ok) return;
  const spot = findSpot(G.save.base, def),
    money = G.save.money;
  if (!spot || !build(G.save, def.id, spot.x, spot.z, 0).ok) return;
  save(G.save);
  homeApi.refresh();
  const cost = money - G.save.money;
  bot?.events.push({ type: "facility-built", t: G.time, raid: G.save.raids - 1, id: def.id, cost });
}
let bot: Bot | null = null;
function botWalkable(x: number, z: number): boolean {
  if (!walkable(x, z)) return false;
  const probe = { x, z };
  collide(probe, PLAYER.radius);
  return Math.hypot(probe.x - x, probe.z - z) < 1e-5;
}
function recoverFromTerrain(me: Player) {
  if (!me.alive || me.zipping || me.interact.fading) return;
  const { x, z } = me.pp;
  const point = recoveryPosition(me.pp, walkable, (x, z) => {
    if (!botWalkable(x, z)) return false;
    // Leave enough room for enemy separation to keep us on land on the following tick.
    return !G.enemies.some((e) => e.active && !e.down && Math.hypot(e.p.x - x, e.p.z - z) < playerGap(e));
  });
  if (!point) return;
  me.pp.set(point.x, standHeight(point.x, point.z), point.z);
  me.vel.set(0, 0, 0);
  bot?.events.push({ type: "terrain-recovery", raid: G.save.raids, raidT: G.raidT, from: { x, z }, to: point });
}
export function setBot(b: Bot) {
  bot = b;
}
let deploying = false;
const routeProfile = new URLSearchParams(location.search).get("botroute");
/** the gun in hand and the other slot, for the bot (core/bot.ts fires at the gun's own interval and range) */
function botGun() {
  const me = localPlayer();
  const o = me.slot === 0 ? 1 : 0,
    od = gunOf(G.save?.guns?.[o]?.inst);
  return {
    slot: me.slot,
    interval: me.hand.stats.interval,
    range: me.hand.stats.range,
    drawing: drawing(me),
    reloadSeconds:
      me.hand.def.reloadMode === "round"
        ? Math.min(me.ammo, me.magSize - me.mag) * me.hand.def.perRound
        : me.hand.def.reload,
    other: od ? { slot: o as 0 | 1, rounds: me.loaded[o] + me.reserve[od.caliber] } : null,
  };
}
function view(): BotObservation {
  const me = localPlayer();
  const nextUse = me.hp < me.maxHp ? nextConsumable(me.pack, G.save.survival, me.hp, me.maxHp) : undefined;
  return {
    t: G.time,
    scene: G.scene === "map" ? "raid" : G.scene,
    demo: DEMO,
    bossRoute: routeProfile === "prepared" || routeProfile === "unprepared" ? routeProfile : undefined,
    lootTiming: {
      searchSeconds: G.crates.reduce((sum, crate) => sum + (crate.session?.elapsed ?? 0), 0),
      itemsTaken: G.crates.reduce(
        (sum, crate) => sum + (crate.session?.slots.filter((slot) => slot.taken).length ?? 0),
        0,
      ),
      opens: G.crates.filter((crate) => crate.started).length,
    },
    raidId: botTelemetry.raidId,
    outcome: botTelemetry.outcome,
    combatEvents: botTelemetry.combatEvents,
    homePanelOpen: homeApi.panelOpen(),
    searching: !!currentSearch(me),
    extracting: !!me.extract.id,
    packMinValue: Math.min(...me.pack.map(worth)),
    exitArmed: Object.fromEntries(exits.map((exit) => [exit.id, exit.armed])),
    player: {
      x: me.pp.x,
      z: me.pp.z,
      unarmed: !G.save.guns[0] && !G.save.guns[1],
      hearts: Math.ceil(me.hp / 34),
      maxHearts: Math.ceil(me.maxHp / 34),
      hp: me.hp,
      maxHp: me.maxHp,
      stamina: me.stamina,
      usingItem: !!me.useItem,
      healItem: nextUse ? HEALS[itemType(nextUse)] : undefined,
      ammo: me.ammo,
      mag: me.mag,
      reloading: me.reloadT >= 0,
      gun: botGun(),
      rolling: me.rollT >= 0,
      packFree: me.packSlots - me.pack.length,
      packValue: packValue(me),
      healing: me.pack.reduce((sum, item) => sum + healingValue(item), 0),
      smoothies: MED_HEALS.reduce((sum, type) => sum + countItems(me.pack, type), 0),
      shotNoise: me.hand.stats.noise,
    },
    enemies: G.enemies.filter(botSees).map(botEnemy),
    boars: routeProfile
      ? G.enemies
          .filter((e) => e.fauna === "boar" && e.active && !e.down && los(me.pp.x, me.pp.z, e.p.x, e.p.z))
          .map((e) => ({ x: e.p.x, z: e.p.z, notice: FAUNA.boar.noticeShot }))
      : undefined,
    bossThreats: bossThreats(me),
    crates: G.crates
      .filter((crate) => crate.kind !== "body")
      .map((c) => {
        const area = areaAt(c.x, c.z);
        return {
          id: c.id,
          x: c.x,
          z: c.z,
          tier: c.tier,
          opened: c.opened,
          starter: c.fixed === "starter",
          type: containerType(c),
          area: area === "wreck" ? "beach" : ["palms", "westbend"].includes(area) ? "checkpoint" : area,
        };
      }),
    bodies: G.crates
      .filter((crate) => crate.kind === "body" && !crate.opened)
      .map((crate) => ({ id: crate.id, x: crate.x, z: crate.z })),
    pickups: G.pickups.map((p) => ({ id: p.id, x: p.p.x, z: p.p.z, item: p.item })),
    exits: exits.map((e) => ({ id: e.id, kind: e.kind, x: e.x, z: e.z, ...exitStatus(e) })),
    portals: portalMarks
      .filter((portal) => !portal.id.startsWith("zip-"))
      .map((portal) => ({ id: portal.id, x: portal.x, z: portal.z, to: portal.to })),
    gates: gates.map((gate) => ({
      id: gate.id,
      x: gate.x,
      z: gate.z,
      nx: gate.nx,
      nz: gate.nz,
      open: gate.open,
      breakable: gate.hp !== undefined,
      usable:
        !gate.locked || me.pack.some((inst) => itemType(inst) === gate.locked) || G.save.keys.includes(gate.locked),
    })),
    stations: stations.flatMap((s) => {
      const id = s.id === "trophies" ? "orders" : s.id === "deploy" ? "ladder" : s.id === "locker" ? "mirror" : s.id;
      return id === "sell" || id === "bench" || id === "orders" || id === "ladder" || id === "mirror" || id === "sal"
        ? [{ id, x: s.x, z: s.z }]
        : [];
    }),
    upgrades: { ...G.save.upgrades },
    walkable: botWalkable,
    path,
    safePath: (fx, fz, tx, tz, allow) => path(fx, fz, tx, tz, 60000, allow),
    los,
    raidT: G.raidT,
    money: G.save.money,
    raids: G.save.raids,
    doorOpen: gridState.doorOpen,
    hasKey: me.pack.some((inst) => itemType(inst) === "vine_key"),
  };
}
function prepareBotSupplies(): boolean {
  const me = localPlayer();
  if (me.useItem) return true;
  const type = preparationFood(G.save.survival);
  if (!type) return false;
  let food = foodForDeficit(G.save.reserved, G.save.survival);
  if (!food && G.save.salMovedIn) {
    const before = G.save.money;
    homeApi.act(`food:buy:${type}`);
    if (G.save.money < before) {
      bot?.events.push({ type: "food-bought", raid: G.save.raids, item: type, cost: before - G.save.money });
    }
    food = foodForDeficit(G.save.reserved, G.save.survival);
  }
  if (!food) return false;
  homeApi.act(`food:use:${itemType(food)}`);
  if (!me.useItem) return false;
  bot?.events.push({ type: "food-prepared", raid: G.save.raids, item: itemType(food) });
  return true;
}
export function botTick(dt: number): Intent {
  const me = localPlayer();
  if (G.scene === "raid") recoverFromTerrain(me);
  const healingReserve = routeProfile === "prepared" ? BOT_POLICY.boss.healing : BOT_POLICY.supplies.ordinaryHealing;
  setBotHealingReserve(me, routeProfile === "unprepared" ? 0 : healingReserve);
  me.botAmmoReserve = routeProfile === "prepared" ? BOT_POLICY.boss.resupplyAmmo : 0;
  const v = view();
  const preparing = G.scene === "bunker" && !deploying && prepareBotSupplies();
  const b: ReturnType<Bot["tick"]> = bot && !preparing ? bot.tick(v, dt) : { move: [0, 0] };
  const canEat =
    !b.fire && !b.roll && !b.melee && !b.heal && !b.reload && !v.player.reloading && !v.bossThreats?.length;
  if (canEat && G.scene === "raid" && !me.useItem && !me.equipping && !me.extract.id) {
    const food = foodForDeficit(me.pack, G.save.survival, true);
    if (food) {
      me.useItem = { id: food, t: 0, time: HEALS[itemType(food)].time };
      cancelReload(me);
      bot?.events.push({ type: "food-used", raid: G.save.raids, item: itemType(food) });
    }
  }
  if (
    G.scene === "raid" &&
    !me.equipping &&
    !me.extract.id &&
    !currentSearch(me) &&
    !v.player.reloading &&
    !b.reload &&
    !b.heal &&
    !b.melee &&
    !b.roll
  ) {
    const index = me.pack.findIndex((inst) => {
      const def = equipDef(inst);
      return def && betterEquipment(inst, me.gear[def.slot]);
    });
    if (index >= 0 && equipFromPack(me, index))
      bot?.events.push({ type: "equipment-start", t: G.time, inst: me.pack[index] });
  }
  if (G.scene !== "bunker") deploying = false;
  if (G.scene === "bunker" && !deploying && !preparing) {
    if (b.ui === "leave") b.interact = true;
    else if (b.buy) {
      const before = G.save.upgrades[b.buy],
        money = G.save.money;
      homeApi.act("up:" + b.buy);
      if (G.save.upgrades[b.buy] > before)
        bot?.events.push({
          type: "upgrade-bought",
          t: G.time,
          raid: G.save.raids - 1,
          upgrade: b.buy,
          level: G.save.upgrades[b.buy],
          cost: money - G.save.money,
        });
    } else if (b.ui === "start") {
      for (const slot of SLOTS) {
        const before = G.save.money;
        if (repair(me, slot))
          bot?.events.push({ type: "equipment-repaired", t: G.time, slot, cost: before - G.save.money });
      }
      const stock = {
        rounds: roundsAtHome(G.save, "ammo45"), // stash stacks now (loot/rounds-home.ts)
        healing: G.save.reserved.reduce((sum, inst) => sum + healingValue(inst), 0),
        money: G.save.money,
        freeSlots: Math.max(0, me.packSlots - G.save.reserved.length),
      };
      for (const action of botResupply(stock, PRICES, routeProfile)) {
        const before = G.save.money;
        homeApi.act(action);
        if (G.save.money < before)
          bot?.events.push({
            type: "supplies-bought",
            t: G.time,
            raid: G.save.raids,
            action,
            cost: before - G.save.money,
          });
      }
      botPlan(); // pinned before the first raid too, so the plan's materials are worth carrying from the start
      setBotPlanNeeds(localPlayer(), shortfall(G.save, ["plan"]));
      if (routeProfile === "prepared") {
        homeApi.act("dest:beach");
        packPreparedAmmo(me);
      }
      deploying = true;
      homeApi.act("deploy");
    } else if (b.interact && !homeApi.panelOpen()) {
      for (const slot of SLOTS) {
        let best = G.save.gear[slot],
          index = -1;
        G.save.locker.forEach((inst, candidate) => {
          if (equipDef(inst)?.slot === slot && betterEquipment(inst, best)) {
            best = inst;
            index = candidate;
          }
        });
        if (index >= 0) equipFromLocker(me, index);
      }
      for (let index = G.save.locker.length - 1; index >= 0; index--)
        if (!equipDef(G.save.locker[index])?.bound) {
          const inst = G.save.locker[index],
            value = sellEquip(index);
          bot?.events.push({ type: "equipment-sold", t: G.time, inst, value });
        }
      botPlan();
      homeApi.act("sellAll");
      botBuild();
      b.interact = false;
    }
  }
  const [x, z] = b.move;
  const length = Math.max(1, Math.hypot(x, z));
  // The bot picks a world target. The mouse input still uses the live camera for the game's aim and recoil rules.
  let aimNdc: { x: number; y: number } | null = null;
  if (b.aim) {
    const p = aimTmp.set(b.aim[0], b.aimY ?? me.pp.y + 1, b.aim[1]).project(G.stage.camera);
    aimNdc = { x: p.x, y: p.y };
  }
  return {
    move: { x: x / length, z: z / length },
    frameYaw: 0,
    aimNdc,
    aimStick: null,
    fire: !!b.fire,
    firePressed: !!b.fire,
    ads: false,
    sprint: !!b.sprint,
    melee: !!b.melee,
    roll: !!b.roll,
    interact: !!b.interact,
    interactHeld: !!b.interact,
    map: false,
    inv: false,
    mini: false,
    reload: !!b.reload && !b.melee && !b.roll && !b.heal,
    heal: !!b.heal,
    swap1: b.swap === 1,
    swap2: b.swap === 2,
    wheel: 0,
    quick: -1,
    cancel: false,
  };
}
