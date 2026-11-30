// Host and Join on screen (research/coop/PROTO.md "Host and join"): one strip at the foot of the Banana Express's
// destination plate, in the plate's own v6 rows and buttons (home/station6.css), so the mouse and the pad reach it the
// way they reach the destination cards; and a pill at the top of the screen while a crew is open. The host clicks
// Host, sends the link; the friend opens it, lands in their own vault and boards when the host launches.
import { G } from "../core/state";
import { sfx } from "../core/audio";
import {
  bindFollowLaunch,
  coop,
  coopDebug,
  hostCoop,
  inviteLink,
  joinCoop,
  leaveCoop,
  onCoopChange,
  setCoopState,
} from "./coop";
import { partner } from "./avatar";

/** the strip's HTML for the current crew state */
export function crewHtml(): string {
  return `<section class="crew6" data-crew>${crewBody()}</section>`;
}
function crewBody(): string {
  const head = `<h4>Play with a friend <span class="q3-dim">co-op · 2 players</span></h4>`;
  const actions = (...b: string[]) => `<div class="actions">${b.join("")}</div>`;
  switch (coop.state) {
    case "idle":
      return `${head}<p>Host a crew and send your friend the link, or join theirs.</p>${actions(
        `<button class="ghost" data-a="coop:host">Host a crew</button>`,
        `<button class="ghost" data-a="coop:joinform">Join with a code</button>`,
      )}`;
    case "joinform":
      return `${head}<div class="crew6-join"><input class="crew6-code" maxlength="6" placeholder="CODE" aria-label="Crew code" autocomplete="off" spellcheck="false"><button data-a="coop:join">Join</button><button class="ghost" data-a="coop:idle">Back</button></div>`;
    case "hosting":
      return coop.code
        ? `${head}<div class="crew6-row"><b class="crew6-big">${coop.code}</b><input class="crew6-link" readonly value="${inviteLink(coop.code)}" aria-label="Invite link"></div><p>Send the link or the code. Your friend shows up here when they join.</p>${actions(
            `<button data-a="coop:copy">Copy invite link</button>`,
            `<button class="ghost" data-a="coop:leave">Stop hosting</button>`,
          )}`
        : `${head}<p>Opening a crew…</p>`;
    case "joining":
      return `${head}<p>Joining crew <b>${coop.code}</b>…</p>${actions(`<button class="ghost" data-a="coop:leave">Cancel</button>`)}`;
    case "connected":
      return coop.role === "host"
        ? `${head}<p><b class="crew6-ok">Your friend is aboard.</b> Pick a destination and launch: they ride the Express with you.</p>${actions(
            `<button class="ghost" data-a="coop:leave">End the crew</button>`,
          )}`
        : `${head}<p><b class="crew6-ok">You're in crew ${coop.code}.</b> Stay in the vault: you launch when your host does.</p>${actions(
            `<button class="ghost" data-a="coop:leave">Leave the crew</button>`,
          )}`;
    case "error":
      return `${head}<p class="crew6-err">${coop.error}</p>${actions(`<button data-a="coop:idle">OK</button>`)}`;
  }
}
/** a crew button on the plate (home/vault-launch.ts launchAct passes "coop:..." here) */
export function coopAct(a: string): boolean {
  if (!a.startsWith("coop:")) return false;
  sfx("ui");
  const what = a.slice(5);
  if (what === "host") void hostCoop();
  else if (what === "joinform") setCoopState("joinform");
  else if (what === "idle") leaveCoop();
  else if (what === "leave") leaveCoop();
  else if (what === "join") void joinCoop(document.querySelector<HTMLInputElement>(".crew6-code")?.value ?? "");
  else if (what === "copy") copyLink();
  return true;
}
function copyLink() {
  const field = document.querySelector<HTMLInputElement>(".crew6-link");
  if (!field) return;
  // the clipboard API needs a secure page (https or localhost); over the LAN, select the link for Ctrl+C instead
  if (navigator.clipboard && isSecureContext) void navigator.clipboard.writeText(field.value);
  field.select();
  const btn = document.querySelector<HTMLButtonElement>('[data-a="coop:copy"]');
  if (btn) btn.textContent = isSecureContext ? "Copied" : "Selected: press Ctrl+C";
}

let pill: HTMLDivElement | null = null;
/** the pill at the top of the screen while a crew is open: who's in it, and in a raid the partner's health */
function updatePill() {
  const show = coop.state === "hosting" || coop.state === "joining" || coop.state === "connected";
  if (!show) {
    pill?.remove();
    pill = null;
    return;
  }
  if (!pill) {
    pill = document.createElement("div");
    pill.className = "crew6-pill";
    document.body.appendChild(pill);
  }
  const p = G.scene === "raid" ? partner() : null;
  const text =
    coop.state === "hosting"
      ? `Crew ${coop.code || "…"} · waiting for your friend`
      : coop.state === "joining"
        ? `Joining crew ${coop.code}…`
        : p
          ? `Crew · partner ${p.alive ? `${Math.max(0, Math.ceil(p.hp))} HP` : "down"}`
          : coop.role === "host"
            ? "Crew of 2 · your friend launches with you"
            : "Crew of 2 · you launch when your host does";
  if (pill.textContent !== text) pill.textContent = text;
}
/** the strip on an open plate follows the crew state */
function updateStrip() {
  const strip = document.querySelector<HTMLElement>("[data-crew]");
  if (!strip) return;
  const typed = strip.querySelector<HTMLInputElement>(".crew6-code")?.value;
  strip.innerHTML = crewBody();
  const code = strip.querySelector<HTMLInputElement>(".crew6-code");
  if (code) {
    code.value = typed ?? "";
    code.focus();
    code.addEventListener("keydown", (e) => {
      e.stopPropagation(); // typing a code is not walking about the vault
      if (e.key === "Enter") void joinCoop(code.value);
    });
  }
}
/** main.ts, once the game is up: an invite link (?join=CODE) joins its crew (not earlier: a page still loading the
 *  island can stall the connection past its time limit) */
export function joinFromLink() {
  const code = new URLSearchParams(location.search).get("join");
  if (code) void joinCoop(code);
}
/** main.ts, at boot: wire the vault launcher, and the strip and pill follow the crew */
export function initCoop(onFollowLaunch: (id: string) => boolean) {
  bindFollowLaunch(onFollowLaunch);
  onCoopChange(() => {
    updateStrip();
    updatePill();
  });
  setInterval(updatePill, 500);
  if (new URLSearchParams(location.search).has("dev"))
    (window as unknown as { __coop: object }).__coop = {
      debug: coopDebug,
      host: hostCoop,
      join: joinCoop,
      leave: leaveCoop,
    };
}
