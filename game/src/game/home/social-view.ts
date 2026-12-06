import type { SocialPlayer, SocialProfile } from "../net/social-api";
import { coop } from "../net/coop";
import { clubsHtml } from "./clubs";

export type SocialTab = "friends" | "requests" | "invites" | "clubs";
export type SocialForm = "" | "friend" | "club-create" | "club-join";
const esc = (text: string) => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const paths = {
  friends: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v2"/>',
  requests: '<path d="M3 5h18v14H3zM3 6l9 7 9-7"/>',
  invites: '<path d="M8 7h8a5 5 0 0 1 5 5l1 5a2 2 0 0 1-3 2l-4-3H9l-4 3a2 2 0 0 1-3-2l1-5a5 5 0 0 1 5-5zM6 10v5M3.5 12.5h5M16 11h.1M19 14h.1"/>',
  clubs: '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3M3 5v5M.5 7.5h5M21 5v5M18.5 7.5h5"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  remove: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
};
export const socialIcon = (kind: keyof typeof paths) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[kind]}</svg>`;
const action = (attribute: string, label: string, icon: keyof typeof paths, disabled = false) =>
  `<button class="v6-btn social-icon-action" ${attribute} title="${esc(label)}" aria-label="${esc(label)}" ${disabled ? "disabled" : ""}>${socialIcon(icon)}</button>`;
function row(person: SocialPlayer, actions: string, note = "") {
  return `<article class="social-list-row" data-social-row data-search="${esc(`${person.name} ${person.id}`)}" data-online="${person.online}">` +
    `<span class="social-avatar" aria-hidden="true">${esc(person.name.slice(0, 1).toLocaleUpperCase())}</span>` +
    `<div class="social-person"><b>${esc(person.name)}</b><small class="social-code">${esc(person.id)}</small>` +
    `<span class="social-presence ${person.online ? "online" : "offline"}">${person.online ? "Online" : "Offline"}</span>${note ? `<small>${esc(note)}</small>` : ""}</div>` +
    `<div class="social-row-actions">${actions}</div></article>`;
}
const empty = (text: string) => `<div class="social-empty">${socialIcon("friends")}<p>${text}</p></div>`;

export function socialDashboardHtml(profile: SocialProfile, tab: SocialTab, form: SocialForm, search: string, onlineOnly: boolean) {
  const tabs: { id: SocialTab; name: string; count: number }[] = [
    { id: "friends", name: "Friends", count: profile.friends.length },
    { id: "requests", name: "Requests", count: profile.incoming.length },
    { id: "invites", name: "Co-op invites", count: profile.invites.length },
    { id: "clubs", name: "Clubs", count: profile.guildInfo ? profile.guildInfo.members.length : profile.publicGuilds?.length ?? 0 },
  ];
  const title = tabs.find(entry => entry.id === tab)!.name;
  let content = "";
  if (tab === "friends") content = profile.friends.map(friend => row(friend,
    action(`data-friend-invite="${friend.id}"`, `Invite ${friend.name} to your room`, "invites", coop.role !== "host" || !coop.code) +
    action(`data-friend-remove="${friend.id}"`, `Remove ${friend.name}`, "remove"))).join("") || empty("No friends yet. Use Add friend to send your first request.");
  if (tab === "requests") content = `<h3>Incoming requests</h3>` + (profile.incoming.map(friend => row(friend,
    `<button class="v6-btn" data-friend-accept="${friend.id}">Accept</button><button class="v6-btn" data-friend-decline="${friend.id}">Decline</button>`)).join("") || `<p>No incoming requests.</p>`) +
    `<h3>Outgoing requests</h3>` + (profile.outgoing.map(friend => row(friend, "", "Awaiting acceptance")).join("") || `<p>No outgoing requests.</p>`);
  if (tab === "invites") content = `<div class="social-room"><button class="v6-btn" data-social-host ${!["idle", "error"].includes(coop.state) ? "disabled" : ""}>Host co-op room</button>` +
    `<span>${coop.code ? `Room: <b class="social-code">${esc(coop.code)}</b>` : "Host a room, then invite someone from Friends."}</span>` +
    `${coop.role ? `<button class="v6-btn" data-social-leave>Leave co-op</button>` : ""}</div>` +
    (profile.invites.map(invite => row(invite.from, `<button class="v6-btn" data-social-join="${invite.code}">Join room</button>`, `Room ${invite.code}`)).join("") || empty("No active co-op invitations."));
  if (tab === "clubs") content = clubsHtml(profile, form === "club-create" || form === "club-join" ? form : "");
  const toolbar = tab === "friends" || tab === "requests" ? `<button class="v6-btn" data-social-form="friend">${socialIcon("plus")}Add friend</button>`
    : tab === "clubs" && !profile.guildInfo ? `<button class="v6-btn" data-social-form="club-create">${socialIcon("plus")}Create club</button><button class="v6-btn" data-social-form="club-join" ${profile.guildRequests?.length ? 'disabled title="Cancel your pending membership request first"' : ""}>${socialIcon("clubs")}Join club</button>` : "";
  const friendForm = form === "friend" && (tab === "friends" || tab === "requests") ? `<section class="social-entry-form"><h3>Add a friend</h3><div class="social-form">` +
    `<label>Friend code<input maxlength="10" data-friend-code placeholder="10-character code"></label><button class="v6-btn" data-friend-request>Send friend request</button>` +
    `<button class="v6-btn" data-social-cancel-form>Cancel</button></div></section>` : "";
  return `<div class="social-identity"><span class="social-avatar" aria-hidden="true">${esc(profile.name.slice(0, 1).toLocaleUpperCase())}</span>` +
    `<div><b>${esc(profile.name)}</b><small>Your friend code: <strong class="social-code">${profile.id}</strong></small></div></div>` +
    `<div class="social-dashboard"><nav class="social-sidebar" aria-label="Social sections">${tabs.map(entry => `<button type="button" data-social-tab="${entry.id}" aria-pressed="${tab === entry.id}">` +
      `${socialIcon(entry.id)}<span>${entry.name}</span><b class="social-count">${entry.count}</b></button>`).join("")}</nav>` +
    `<section class="social-content" aria-label="${title}"><div class="social-content-header"><h3>${title}</h3><div class="social-toolbar">${toolbar}</div></div>` +
    `<div class="social-search"><label>Search names or codes<input type="search" data-social-search value="${esc(search)}" placeholder="Name or code"></label>` +
    (tab === "friends" ? `<label class="social-online-filter"><input type="checkbox" data-social-online ${onlineOnly ? "checked" : ""}>Online only</label>` : "") +
    `<span data-social-filter-count></span></div>${friendForm}<div class="social-list">${content}</div><p data-social-filter-empty hidden>No matching names or codes.</p></section></div>`;
}
