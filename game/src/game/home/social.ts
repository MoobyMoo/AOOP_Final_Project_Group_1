import { socialIdentity, socialServer, setSocialServer, socialRequest, createSocialProfile, type SocialProfile } from "../net/social-api";
import { coop, hostCoop, leaveCoop } from "../net/coop";
import { head } from "./plate";
import "./social.css";
import { clubsHtml } from "./clubs";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function socialHtml() {
  return `${head("Friends and clubs", "Social profiles are separate from character save slots")}` +
    `<p data-social-status role="status" aria-live="polite">Connecting…</p><div data-social-main></div>` +
    `<details><summary>Service connection</summary><div class="social-form"><label>Service address (blank uses this website)` +
    `<input type="url" data-social-server value="${esc(socialServer())}" placeholder="https://your-service.example"></label>` +
    `<button class="v6-btn" data-social-connect>Save address and connect</button></div></details>` +
    `<div class="social-form"><button class="v6-btn" data-social-refresh>Refresh</button><button class="v6-btn" data-close>Close</button></div>`;
}
export function mountSocial(root: HTMLElement, join: (code: string) => void) {
  const main = root.querySelector<HTMLElement>("[data-social-main]")!;
  const status = root.querySelector<HTMLElement>("[data-social-status]")!;
  let cached: SocialProfile | null = null;
  let busy = false;
  let dirty = false;
  let formDirty = false;
  let composer: { kind: "reply" | "edit"; id: string } | null = null;
  const changed = (event: Event) => {
    if (!(event.target as Element).matches("[data-club-message]")) formDirty = true;
    dirty = formDirty || !!composer || !!main.querySelector<HTMLTextAreaElement>("[data-club-message]")?.value;
  };
  main.addEventListener("input", changed);
  main.addEventListener("change", changed);
  const message = (error: unknown) => { if (root.isConnected) status.textContent = error instanceof Error ? error.message : "Social action failed."; };
  function render(profile: SocialProfile | null) {
    cached = profile;
    if (!profile) {
      main.innerHTML = `<p>Create a social profile to get a friend code. This browser remembers your profile for this service.</p>` +
        `<div class="social-form"><label>Display name<input maxlength="24" data-social-name placeholder="Your name"></label>` +
        `<button class="v6-btn" data-social-create>Create social profile</button></div>`;
      return;
    }
    main.innerHTML = `<h3>${esc(profile.name)}</h3><p>Your friend code: <strong class="social-code">${profile.id}</strong></p>` +
      `<div class="social-form"><label>Friend code<input maxlength="10" data-friend-code placeholder="10-character code"></label>` +
      `<button class="v6-btn" data-friend-request>Send friend request</button></div>` +
      `<div class="social-form"><button class="v6-btn" data-social-host ${!["idle", "error"].includes(coop.state) ? "disabled" : ""}>Host co-op room</button>` +
      `<span>${coop.code ? `Room: ${esc(coop.code)}` : "Host a room to invite friends."}</span>` +
      `${coop.role ? `<button class="v6-btn" data-social-leave>Leave co-op</button>` : ""}</div>` +
      `<h3>Friends (${profile.friends.length})</h3>` + (profile.friends.map((friend) =>
        `<article class="social-card"><span><b>${esc(friend.name)}</b> · ${friend.online ? "Online" : "Offline"}<small>${friend.id}</small></span>` +
        `<button class="v6-btn" data-friend-invite="${friend.id}" ${coop.role !== "host" || !coop.code ? "disabled" : ""}>Invite to room</button>` +
        `<button class="v6-btn" data-friend-remove="${friend.id}">Remove</button></article>`).join("") || `<p>No friends yet.</p>`) +
      `<h3>Friend requests (${profile.incoming.length})</h3>` + profile.incoming.map((friend) =>
        `<article class="social-card"><b>${esc(friend.name)} · ${friend.id}</b><button class="v6-btn" data-friend-accept="${friend.id}">Accept</button>` +
        `<button class="v6-btn" data-friend-decline="${friend.id}">Decline</button></article>`).join("") +
      `<p>${profile.outgoing.length} outgoing requests pending.</p><h3>Co-op invitations</h3>` +
      (profile.invites.map((invite) => `<article class="social-card"><span>${esc(invite.from.name)} · Room ${invite.code}</span>` +
        `<button class="v6-btn" data-social-join="${invite.code}">Join room</button></article>`).join("") || `<p>No active invitations.</p>`) + clubsHtml(profile);
  }
  async function refresh() {
    if (!root.isConnected || busy) return;
    if (!socialIdentity()) { render(null); status.textContent = "Create a profile to connect with friends."; return; }
    try {
      const profile = await socialRequest("/me");
      if (!root.isConnected || busy) return;
      cached = profile;
      if (!dirty && !composer && !(document.activeElement?.matches("input,textarea,select") && main.contains(document.activeElement))) render(profile);
      status.textContent = "Connected. Friend lists refresh automatically.";
    } catch (error) { message(error); }
  }
  root.addEventListener("click", async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button");
    if (!button || busy) return;
    if (button.hasAttribute("data-social-refresh")) { if (dirty || composer) { status.textContent = "Save your changes or cancel the reply / edit before refreshing."; return; } void refresh(); return; }
    if (button.dataset.clubReply || button.dataset.clubEdit || button.hasAttribute("data-club-compose-cancel")) {
      const id = button.dataset.clubReply || button.dataset.clubEdit;
      const post = cached?.guildInfo?.messages.find(message => message.id === id && !message.deleted);
      const textarea = main.querySelector<HTMLTextAreaElement>("[data-club-message]");
      if (!textarea) return;
      if (id && !post) { status.textContent = "This message is no longer available."; return; }
      if (id && textarea.value.trim()) { status.textContent = "Post your draft or cancel the current reply / edit first."; return; }
      composer = id ? { kind: button.dataset.clubEdit ? "edit" : "reply", id } : null;
      textarea.value = composer?.kind === "edit" ? post!.text : "";
      main.querySelector<HTMLElement>("[data-club-composer-label]")!.textContent = composer ? `${composer.kind === "edit" ? "Editing your message" : `Reply to ${post!.from.name}`}` : "New message";
      main.querySelector<HTMLButtonElement>("[data-club-compose-cancel]")!.hidden = !composer;
      main.querySelector<HTMLButtonElement>("[data-club-post]")!.textContent = composer?.kind === "edit" ? "Save message" : composer ? "Post reply" : "Post message";
      dirty = formDirty || !!composer;
      textarea.focus(); textarea.scrollIntoView({ block: "center" }); return;
    }
    if (button.hasAttribute("data-social-host")) {
      void hostCoop(); status.textContent = "Opening co-op room…";
      setTimeout(() => { if (root.isConnected && cached) render(cached); }, 1500); return;
    }
    if (button.hasAttribute("data-social-leave")) { leaveCoop(); if (cached) render(cached); return; }
    if (button.dataset.socialJoin) {
      if (coop.role) { status.textContent = "Leave your current co-op room first."; return; }
      join(button.dataset.socialJoin); return;
    }
    if ((button.dataset.friendRemove || button.dataset.clubKick || button.dataset.clubPromote || button.dataset.clubRole || button.dataset.clubDelete || button.hasAttribute("data-club-leave")) && button.dataset.confirm !== "yes") {
      button.dataset.confirm = "yes"; button.textContent = "Confirm"; return;
    }
    busy = true; button.disabled = true;
    try {
      if (button.hasAttribute("data-social-connect")) {
        if (coop.role) throw new Error("Leave co-op before changing services.");
        setSocialServer(root.querySelector<HTMLInputElement>("[data-social-server]")!.value);
        busy = false; await refresh(); return;
      }
      let profile: SocialProfile | null = null;
      const clubSettings = () => ({ name: main.querySelector<HTMLInputElement>("[data-club-name]")!.value,
        description: main.querySelector<HTMLInputElement>("[data-club-description]")!.value,
        visibility: main.querySelector<HTMLSelectElement>("[data-club-visibility]")!.value,
        maxMembers: Number(main.querySelector<HTMLInputElement>("[data-club-limit]")!.value) });
      if (button.hasAttribute("data-social-create")) profile = await createSocialProfile(main.querySelector<HTMLInputElement>("[data-social-name]")!.value);
      else if (button.hasAttribute("data-friend-request")) profile = await socialRequest("/friends/request", { code: main.querySelector<HTMLInputElement>("[data-friend-code]")!.value.trim().toUpperCase() });
      else if (button.dataset.friendAccept || button.dataset.friendDecline) profile = await socialRequest("/friends/respond", { id: button.dataset.friendAccept || button.dataset.friendDecline, accept: !!button.dataset.friendAccept });
      else if (button.dataset.friendRemove) profile = await socialRequest("/friends/remove", { id: button.dataset.friendRemove });
      else if (button.dataset.friendInvite) profile = await socialRequest("/party/invite", { id: button.dataset.friendInvite, code: coop.code });
      else if (button.hasAttribute("data-club-create")) profile = await socialRequest("/guild/create", clubSettings());
      else if (button.hasAttribute("data-club-settings")) profile = await socialRequest("/guild/settings", clubSettings());
      else if (button.hasAttribute("data-club-join") || button.dataset.clubJoinCode) profile = await socialRequest("/guild/join", { code: button.dataset.clubJoinCode || main.querySelector<HTMLInputElement>("[data-club-code]")!.value.trim().toUpperCase() });
      else if (button.hasAttribute("data-club-cancel")) profile = await socialRequest("/guild/cancel", {});
      else if (button.dataset.clubAccept || button.dataset.clubDecline) profile = await socialRequest("/guild/respond", { id: button.dataset.clubAccept || button.dataset.clubDecline, accept: !!button.dataset.clubAccept });
      else if (button.dataset.clubKick) profile = await socialRequest("/guild/kick", { id: button.dataset.clubKick });
      else if (button.dataset.clubPromote) profile = await socialRequest("/guild/leader", { id: button.dataset.clubPromote });
      else if (button.dataset.clubRole) profile = await socialRequest("/guild/role", { id: button.dataset.clubRole, role: button.dataset.role });
      else if (button.dataset.clubDelete) profile = await socialRequest("/guild/message/delete", { id: button.dataset.clubDelete });
      else if (button.hasAttribute("data-club-leave")) profile = await socialRequest("/guild/leave", {});
      else if (button.hasAttribute("data-club-post")) profile = await socialRequest(composer?.kind === "edit" ? "/guild/message/edit" : "/guild/message", {
        text: main.querySelector<HTMLTextAreaElement>("[data-club-message]")!.value,
        ...(composer ? composer.kind === "edit" ? { id: composer.id } : { parentId: composer.id } : {}),
      });
      if (profile && root.isConnected) { dirty = formDirty = false; composer = null; render(profile); status.textContent = "Saved."; }
    } catch (error) { message(error); }
    finally { busy = false; button.disabled = false; }
  });
  void refresh();
  const timer = setInterval(() => { if (!root.isConnected) clearInterval(timer); else void refresh(); }, 10000);
}
