// Co-op, from Host and Join to the raid (research/coop/PROTO.md). Off until a player clicks Host or opens an invite
// link (?join=CODE): solo never touches any of it. The host's every raid is a co-op raid while a guest is connected
// (net/host.ts); the guest launches when its host does and plays the host's raid (net/guest.ts).
import { G } from "../core/state";
import { hud } from "../ui/hudport";
import { connectTrace, hostGame, joinGame, validCode } from "./connect";
import { MSG, decodeJson, encodeJson } from "./protocol";
import { hostConnected, hostDisconnected, hostMessage, hostStats } from "./host";
import { guestConnected, guestDisconnected, guestMessage, guestRaid, guestStats, guestTeleport } from "./guest";
import type { RaidStart } from "./guest";
import { replicaStats } from "./replica";
import type { PartnerInfo } from "./avatar";
import type { Transport } from "./transport";
import { ownCrewReport, receiveCrewReport, clearCrewTactics, type CrewPing } from "./crew-tactics";
import { localPlayer } from "../core/players";

export type CoopState = "idle" | "joinform" | "hosting" | "joining" | "connected" | "error";
export const coop = {
  role: null as null | "host" | "guest",
  state: "idle" as CoopState,
  code: "",
  error: "",
};
let link: Transport | null = null;
let crewPing: CrewPing | undefined, nextCrewReport = 0, nextPing = 0, pingId = 0, crewSeed = -1;
export function syncCrewReport() {
  if (coop.state !== "connected" || G.scene !== "raid" || performance.now() < nextCrewReport) return;
  if (crewSeed !== G.seed) { crewSeed = G.seed; crewPing = undefined; }
  nextCrewReport = performance.now() + 1000;
  link?.send("reliable", encodeJson(MSG.CREW_REPORT, ownCrewReport(crewPing)));
}
export function sendCrewPing(kind: CrewPing["kind"]) {
  if (coop.state !== "connected" || G.scene !== "raid" || !localPlayer().alive || performance.now() < nextPing) return false;
  nextPing = performance.now() + 2000;
  const p = localPlayer().pp;
  crewSeed = G.seed; crewPing = { id: ++pingId, kind, x: p.x, z: p.z }; nextCrewReport = 0; syncCrewReport();
  return true;
}
let abort: AbortController | null = null;
let launchFollow: (id: string) => boolean = () => false;
/** main.ts wires the vault's pod launcher at boot (CODE_STANDARDS 5) so net/ does not import home/ */
export function bindFollowLaunch(fn: (id: string) => boolean) {
  launchFollow = fn;
}
const listeners = new Set<() => void>();
/** the crew strip and pill redraw on every change (net/coop-ui.ts) */
export const onCoopChange = (fn: () => void) => listeners.add(fn);
function changed() {
  for (const fn of listeners) fn();
}
export function setCoopState(state: CoopState) {
  if (state !== "connected") { clearCrewTactics(); crewPing = undefined; nextCrewReport = nextPing = 0; }
  coop.state = state;
  changed();
}
const myInfo = (): PartnerInfo => ({ look: G.save.look, gear: G.save.gear });
export const inviteLink = (code: string) => {
  const signal = new URLSearchParams(location.search).get("signal");
  return `${location.origin}${location.pathname}?join=${code}${signal ? `&signal=${encodeURIComponent(signal)}` : ""}`;
};

/** Host: open a room and wait for a friend */
export async function hostCoop() {
  if (coop.state !== "idle" && coop.state !== "error") return;
  abort = new AbortController();
  Object.assign(coop, { role: "host", code: "", error: "" });
  setCoopState("hosting");
  try {
    attach(
      await hostGame((code) => {
        coop.code = code;
        changed();
      }, abort.signal),
    );
  } catch (e) {
    fail(e);
  }
}
/** Join: the code from an invite link or typed in */
export async function joinCoop(raw: string) {
  const code = raw.trim().toUpperCase();
  if (!validCode(code)) return fail(new Error("A crew code is six letters and numbers"));
  if (coop.state === "connected") return;
  abort = new AbortController();
  Object.assign(coop, { role: "guest", code, error: "" });
  setCoopState("joining");
  try {
    attach(await joinGame(code, abort.signal));
    link?.send("reliable", encodeJson(MSG.HELLO, myInfo()));
  } catch (e) {
    fail(e);
  }
}
/** Leave: close the connection (or stop waiting) */
export function leaveCoop() {
  abort?.abort();
  abort = null;
  link?.close();
  link = null;
  Object.assign(coop, { role: null, code: "", error: "" });
  setCoopState("idle");
}
function fail(e: unknown) {
  if (abort?.signal.aborted) return;
  link?.close();
  link = null;
  coop.error = e instanceof Error && !/^signalling/.test(e.message) ? e.message : "Couldn't reach the crew service";
  setCoopState("error");
}
function attach(t: Transport) {
  link = t;
  t.onMessage = (_channel, bytes) => {
    try {
      message(t, bytes);
    } catch (e) {
      console.warn("co-op: a bad message was dropped", e);
    }
  };
  t.onClose = closed;
}
function message(t: Transport, bytes: Uint8Array) {
  switch (bytes[0]) {
    case MSG.CREW_REPORT:
      if (coop.state === "connected" && bytes.length < 8192) receiveCrewReport(decodeJson<unknown>(bytes));
      return;
    case MSG.HELLO:
      hostConnected(t, decodeJson<PartnerInfo>(bytes));
      t.send("reliable", encodeJson(MSG.WELCOME, myInfo()));
      setCoopState("connected");
      return;
    case MSG.WELCOME:
      guestConnected(t, decodeJson<PartnerInfo>(bytes));
      setCoopState("connected");
      return;
    case MSG.RAID:
      followHost(t, decodeJson<RaidStart>(bytes));
      return;
  }
  if (coop.role === "host") hostMessage(bytes);
  else guestMessage(bytes);
}
/** the host launched: board the Express too (from the vault only; anywhere else, tell the host this raid is solo) */
function followHost(t: Transport, start: RaidStart) {
  if (G.scene === "bunker") {
    guestRaid(start);
    if (launchFollow(start.dest)) return;
  }
  hud.toast("Your host launched without you: wait at the Banana Express for their next run");
  t.send("reliable", encodeJson(MSG.LEFT, { guest: true }));
}
function closed() {
  const wasConnected = coop.state === "connected";
  if (coop.role === "host") hostDisconnected();
  else guestDisconnected();
  link = null;
  if (!wasConnected) return;
  Object.assign(coop, { role: null, code: "", error: "The crew connection closed" });
  setCoopState("error");
}

/** the tests' and the bad-network report's view (tools/coop/cooptest.mjs) */
export function coopDebug() {
  return {
    ...coop,
    traffic: link?.traffic ?? null,
    trace: [...connectTrace],
    host: hostStats,
    guest: { ...guestStats, ...replicaStats() },
    teleport: guestTeleport,
  };
}
