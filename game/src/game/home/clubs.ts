import type { SocialProfile } from "../net/social-api";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function clubsHtml(profile: SocialProfile) {
  const club = profile.guildInfo;
  if (!club) return `<h2>Clubs</h2><p>Create a club or request membership using a club code. Each profile can join one club, with up to 30 members.</p>` +
    `<div class="social-form"><label>Club name<input maxlength="30" data-club-name></label><label>Description<input maxlength="200" data-club-description></label>` +
    `<button class="v6-btn" data-club-create>Create club</button></div>` +
    (profile.guildRequests?.length ? `<p>Pending: ${esc(profile.guildRequests[0].name)}</p><button class="v6-btn" data-club-cancel>Cancel membership request</button>` :
      `<div class="social-form"><label>Club code<input maxlength="8" data-club-code></label><button class="v6-btn" data-club-join>Request to join</button></div>`);
  const leader = club.owner === profile.id;
  return `<h2>${esc(club.name)}</h2><p>${esc(club.description)}</p><p>Club code: <strong class="social-code">${club.id}</strong> · ${club.members.length}/30 members</p>` +
    club.members.map((member) => `<article class="social-card"><span><b>${esc(member.name)}</b> · ${member.id === club.owner ? "Leader" : "Member"} · ${member.online ? "Online" : "Offline"}</span>` +
      (leader && member.id !== profile.id ? `<button class="v6-btn" data-club-promote="${member.id}">Make leader</button><button class="v6-btn" data-club-kick="${member.id}">Remove member</button>` : "") + `</article>`).join("") +
    (leader ? `<h3>Membership requests</h3>` + (club.requests.map((member) => `<article class="social-card"><b>${esc(member.name)}</b>` +
      `<button class="v6-btn" data-club-accept="${member.id}">Accept</button><button class="v6-btn" data-club-decline="${member.id}">Decline</button></article>`).join("") || `<p>No pending requests.</p>`) : "") +
    `<h3>Club board</h3>` + club.messages.slice(-10).map((message) => `<article class="social-card"><p><b>${esc(message.from.name)}</b><br>${esc(message.text)}</p></article>`).join("") +
    `<div class="social-form"><label>Message<textarea maxlength="280" data-club-message></textarea></label><button class="v6-btn" data-club-post>Post message</button></div>` +
    `<button class="v6-btn" data-club-leave>Leave club</button>`;
}
