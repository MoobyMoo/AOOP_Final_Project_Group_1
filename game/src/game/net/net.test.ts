// The co-op wire (npm run test:net): every message survives a round trip, a cut-off message is refused, the stick
// rounds the same way on both sides, and the bad-network conditioner keeps reliable messages in order. The live
// two-browser test is tools/coop/cooptest.mjs (npm run test:coop).
import { Reader, Writer } from "./wire";
import {
  MSG,
  quantizeAxis,
  readCommands,
  readSnapshot,
  writeAvatar,
  writeBody,
  writeCommands,
  writeEnemies,
  writeSnapHead,
  type WireCommand,
} from "./protocol";
import { readHit, readHurt, readNumbers, readShot, writeHit, writeHurt, writeNumbers, writeShot } from "./events";
import { ConditionedTransport, parseNetsim } from "./conditioner";
import { Inbox, newTraffic, type Channel, type Transport } from "./transport";

let passed = 0;
function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`FAIL ${what}`);
  passed++;
}
const near = (a: number, b: number, e = 1e-4) => Math.abs(a - b) <= e;
/** the same direction (a yaw crosses the wire as a fraction of a turn) */
const sameYaw = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-3;
const w = new Writer();

{
  const bytes = w.reset().u8(7).i8(-3).u16(65000).i16(-12345).u32(4000000000).f32(1.5).str("bonk").finish();
  const r = new Reader(bytes);
  check(r.u8() === 7 && r.i8() === -3 && r.u16() === 65000 && r.i16() === -12345, "small integers round-trip");
  check(r.u32() === 4000000000 && r.f32() === 1.5 && r.str() === "bonk", "big integers, floats and strings too");
  r.done();
  let threw = false;
  try {
    new Reader(bytes.subarray(0, 3)).u32();
  } catch {
    threw = true;
  }
  check(threw, "a cut-off message is refused");
}
{
  const cmd: WireCommand = {
    seq: 41,
    mx: quantizeAxis(0.7071),
    mz: quantizeAxis(-0.7071),
    speed: 5.25,
    sprinting: true,
    rollStart: false,
    aimYaw: -2.5,
    aimX: 12.5,
    aimZ: -40.25,
    ads: true,
    gun: 3,
    reloadT: 0.5,
    meleeT: -1,
  };
  const [back] = readCommands(writeCommands(w, [cmd]));
  check(back.seq === 41 && back.mx === cmd.mx && back.mz === cmd.mz, "a command's stick arrives exactly as rounded");
  check(
    near(back.speed, 5.25) && near(back.aimYaw, -2.5) && back.sprinting && back.ads && !back.rollStart,
    "and its decisions",
  );
  check(back.meleeT === -1 && near(back.reloadT, 0.5, 0.01) && back.gun === 3, "and what its hands do");
  check(quantizeAxis(quantizeAxis(0.3)) === quantizeAxis(0.3), "rounding the stick twice changes nothing");
}
{
  writeSnapHead(w, 900, 41, 2);
  const body = {
    x: 10.5,
    y: 1,
    z: -3,
    vx: 2,
    vz: 0,
    rollT: -1,
    rdx: 0,
    rdz: 1,
    skidT: 0,
    rollCd: 0.2,
    hp: 80,
    maxHp: 100,
    alive: true,
  };
  writeBody(w, body);
  writeAvatar(w, {
    x: 1,
    y: 0,
    z: 2,
    moveYaw: 1,
    aimYaw: -1,
    vx: 3,
    vz: -4,
    rollT: -1,
    meleeT: -1,
    reloadT: 0.25,
    fireT: 1,
    hurtT: -1,
    alive: true,
    gone: false,
    swimming: false,
    sprinting: true,
    gun: 0,
    hp: 55,
    bonkT: 0,
  });
  writeEnemies(w, [
    {
      id: 12,
      kind: "bandit",
      x: -120.37,
      y: 0.5,
      z: 88.01,
      face: 3,
      vx: 1.5,
      vz: -2,
      state: "windup",
      t: 0.4,
      hp: 30,
      max: 48,
      down: false,
      active: true,
      visible: true,
    },
  ]);
  const s = readSnapshot(w.finish());
  check(s.tick === 900 && s.ack === 41 && s.healAck === 2, "a snapshot's header round-trips");
  check(!!s.body && s.body.x === 10.5 && s.body.hp === 80 && s.body.alive, "the guest's body exactly");
  check(!!s.avatar && sameYaw(s.avatar.aimYaw, -1) && s.avatar.sprinting && s.avatar.hp === 55, "the host's body");
  const e = s.enemies[0];
  check(e.id === 12 && e.kind === "bandit" && e.state === "windup" && near(e.x, -120.37, 0.02), "an enemy within 2 cm");
  check(sameYaw(e.face, 3) && near(e.t, 0.4, 0.02) && e.hp === 30 && e.active && !e.down, "its state");
}
{
  const shot = readShot(
    writeShot(w, {
      shooter: 2,
      enemyId: 0xffff,
      gun: 4,
      x: 1,
      y: 1.1,
      z: 2,
      dmg: 18,
      speed: 48,
      range: 30,
      crit: true,
      head: 9,
      yaws: [0.1, -0.2],
    }),
  );
  check(
    shot.dmg === 18 && shot.crit && shot.head === 9 && shot.yaws.length === 2 && near(shot.yaws[1], -0.2),
    "a shot",
  );
  const at = { x: 1, y: 2, z: 3 };
  const hitOf = (weapon: string, head: boolean) =>
    readHit(
      writeHit(w, { enemyId: 5, n: 12, crit: false, kill: true, armoured: true, mine: true, head, weapon, ...at }),
    );
  const hit = hitOf("kingpin45", true);
  check(hit.kill && hit.mine && hit.armoured && !hit.crit && hit.n === 12 && hit.z === 3, "a hit");
  // a guest's KO record crosses with the hit (jobs with a weapon or headshot condition, story/raid.ts)
  check(hit.head && hit.weapon === "kingpin45", "a hit carries the KO's headshot and gun");
  check(hitOf("briefcase", false).weapon === "briefcase" && !hitOf("briefcase", false).head, "and the briefcase");
  check(hitOf("", false).weapon === "", "and no weapon");
  const hurt = readHurt(writeHurt(w, { n: 9, fromX: 3, fromZ: 4, armoured: false, src: "bandit gun" }));
  check(hurt.n === 9 && hurt.src === "bandit gun" && hurt.fromZ === 4, "a hurt");
  const nums = readNumbers(writeNumbers(w, MSG.HEAL, [3, 25]));
  check(nums[0] === 3 && nums[1] === 25, "a heal");
}
{
  check(parseNetsim(null) === null && parseNetsim("150,5")?.loss === 0.05, "?netsim=150,5 is 150 ms and 5% loss");
  const got: number[] = [];
  const fake: Transport = {
    open: true,
    traffic: newTraffic(),
    onMessage: () => {},
    onClose: () => {},
    send: (_c: Channel, b: Uint8Array) => (got.push(b[0]), true),
    close: () => {},
  };
  const link = new ConditionedTransport(fake, { rttMs: 40, jitterMs: 15, loss: 0.3, seed: 1 });
  for (let i = 0; i < 40; i++) link.send("reliable", new Uint8Array([i]));
  await new Promise((r) => setTimeout(r, 400));
  check(
    got.length === 40 && got.every((v, i) => v === i),
    "a bad network delays reliable messages but keeps them all, in order",
  );
  check(link.resent > 0, "and some of them were resent");
}
{
  // the join race (PROTO.md "Join"): the guest's hello can land before the host listens; it must wait, not vanish
  const inbox = new Inbox(),
    heard: number[] = [];
  inbox.deliver("reliable", new Uint8Array([MSG.HELLO]));
  inbox.onMessage = (_c, b) => heard.push(b[0]);
  inbox.deliver("reliable", new Uint8Array([MSG.SNAP]));
  check(
    heard.join() === `${MSG.HELLO},${MSG.SNAP}`,
    "a message before anyone listens is delivered when they do, in order",
  );
}
console.log(`net: ${passed} checks passed`);
