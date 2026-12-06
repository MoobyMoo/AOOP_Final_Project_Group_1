import type { SocialProfile } from "../net/social-api";
import { socialAvatar, socialPresence, clubBadge, clubRoleBadge, clubVisibilityBadge } from "./social-art";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const options = (value: string) => '<option value="public" ' + (value === 'public' ? 'selected' : '') + '>Public · join immediately</option>' +
  '<option value="private" ' + (value === 'private' ? 'selected' : '') + '>Private · approval required</option>';
const preferences = (visibility = 'private', maxMembers = 30) =>
  '<label>Membership<select data-club-visibility>' + options(visibility) + '</select></label>' +
  '<label>Member limit (2–100)<input type="number" min="2" max="100" step="1" data-club-limit value="' + maxMembers + '"></label>';
export function clubsHtml(profile: SocialProfile, form: "" | "club-create" | "club-join" = "") {
  const club = profile.guildInfo;
  if (!club) return '<h2>Clubs</h2><p>Each profile can join one club. Public clubs accept members immediately; private clubs require leader or officer approval.</p>' +
    (form === 'club-create' ? '<section class="social-entry-form"><h3>Create a club</h3><div class="social-form"><label>Club name<input maxlength="30" data-club-name></label><label>Description<input maxlength="200" data-club-description></label>' +
    preferences() + '<button class="v6-btn" data-club-create>Create club</button><button class="v6-btn" data-social-cancel-form>Cancel</button></div></section>' : '') +
    (profile.guildRequests?.length ? '<p>Pending: ' + esc(profile.guildRequests[0].name) + '</p><button class="v6-btn" data-club-cancel>Cancel membership request</button>' :
      (form === 'club-join' ? '<section class="social-entry-form"><h3>Join a club</h3><div class="social-form"><label>Club code<input maxlength="8" data-club-code></label><button class="v6-btn" data-club-join>Join / request membership</button><button class="v6-btn" data-social-cancel-form>Cancel</button></div></section>' : '') +
      '<h3>Public clubs</h3>' + ((profile.publicGuilds ?? []).map(entry => '<article class="social-card" data-social-row data-search="' + esc(entry.name + ' ' + entry.id) + '"><div class="club-directory-identity">' + clubBadge(entry) + '<span><b>' + esc(entry.name) + '</b><small>' + esc(entry.description) + '</small>' + entry.members + '/' + entry.maxMembers + ' members · ' + entry.id + '</span></div>' +
        '<button class="v6-btn" data-club-join-code="' + entry.id + '" ' + (entry.members >= entry.maxMembers ? 'disabled' : '') + '>Join</button></article>').join('') || '<p>No public clubs available.</p>'));
  const leader = club.owner === profile.id, officer = club.members.some(member => member.id === profile.id && member.role === 'officer');
  const manager = leader || officer;
  const activityLabels: Record<string, string> = {
    created: "created the club", joined: "joined the club", left: "left the club", requested: "requested membership",
    approved: "approved membership for", declined: "declined membership for", removed: "removed member",
    leader: "transferred leadership to", role: "changed the role of", settings: "updated club settings",
    announcement: "updated the pinned announcement", "announcement-cleared": "cleared the pinned announcement",
  };
  const activity = `<details class="club-activity"><summary>◷ Club activity · ${(club.activity ?? []).length}/100 retained events</summary>` +
    `<p>Newest first. Membership, leadership and management changes are recorded from this update onward.</p><ol>` +
    [...(club.activity ?? [])].reverse().map(entry => `<li><b>${esc(entry.actor.name)}</b> ${esc(activityLabels[entry.kind] ?? entry.kind)}` +
      `${entry.target ? ` <b>${esc(entry.target.name)}</b>` : ""}${entry.detail ? ` · ${esc(entry.detail)}` : ""}` +
      `<small>${esc(new Date(entry.at).toLocaleString())}</small></li>`).join("") + `</ol>${club.activity?.length ? "" : "<p>No activity recorded yet.</p>"}</details>`;
  const announcement = `<section class="club-announcement"><h3>📌 Club announcement</h3>` +
    (club.announcement ? `<p>${esc(club.announcement.text)}</p><small>${esc(club.announcement.from.name)} · ${esc(new Date(club.announcement.at).toLocaleString())}</small>` : `<p>No announcement posted.</p>`) +
    (manager ? `<details><summary>Edit pinned announcement</summary><label>Announcement (500 characters)<textarea maxlength="500" data-club-announcement>${esc(club.announcement?.text ?? "")}</textarea></label><button class="v6-btn" data-club-announcement-save>Save announcement</button><small>Save empty text to clear the announcement.</small></details>` : "") + `</section>`;
  const settings = leader ? '<details><summary>Club settings</summary><div class="social-form"><label>Club name<input maxlength="30" data-club-name value="' + esc(club.name) + '"></label>' +
    '<label>Description<input maxlength="200" data-club-description value="' + esc(club.description) + '"></label>' + preferences(club.visibility, club.maxMembers) +
    '<button class="v6-btn" data-club-settings>Save club settings</button></div><p>Pending requests remain available for review when switching membership mode.</p></details>' : '';
  const board = club.messages.map(message => {
    const parent = message.parentId ? club.messages.find(entry => entry.id === message.parentId) : null;
    const own = message.from.id === profile.id;
    return '<article class="club-post" data-club-post-id="' + esc(message.id) + '"><header><b>' + esc(message.from.name) + '</b> · ' +
      esc(new Date(message.at).toLocaleString()) + (message.editedAt ? ' · Edited' : '') + '</header>' +
      (message.parentId ? '<blockquote>Reply to ' + (parent ? esc(parent.from.name) + ': ' + esc(parent.deleted ? 'Message deleted' : parent.text) : 'an earlier message no longer on this board') + '</blockquote>' : '') +
      '<p>' + esc(message.deleted ? 'Message deleted' : message.text) + '</p>' + (!message.deleted ? '<div class="club-post-actions"><button class="v6-btn" data-club-reply="' + esc(message.id) + '">Reply</button>' +
        (own ? '<button class="v6-btn" data-club-edit="' + esc(message.id) + '">Edit</button>' : '') +
        (own || manager ? '<button class="v6-btn" data-club-delete="' + esc(message.id) + '">Delete</button>' : '') + '</div>' : '') + '</article>';
  }).join('');
  return '<header class="club-identity">' + clubBadge(club, 88) + '<div><h2>' + esc(club.name) + '</h2><p>' + esc(club.description) + '</p><p>Club code: <strong class="social-code">' + club.id + '</strong> · ' + clubVisibilityBadge(club.visibility) + ' · ' + club.members.length + '/' + club.maxMembers + ' members</p></div></header>' +
    announcement + '<p>Officers review applications, remove ordinary members, manage announcements and moderate messages. Only the leader changes roles, settings or leadership.</p>' + settings +
    club.members.map(member => '<article class="social-card" data-social-row data-search="' + esc(member.name + ' ' + member.id) + '"><span class="social-member-person">' + socialAvatar(member) + '<span><b>' + esc(member.name) + '</b> ' + clubRoleBadge(member.role) + ' ' + socialPresence(member.online) + '</span></span>' +
      '<div class="social-member-actions">' + (leader && member.id !== profile.id ? '<button class="v6-btn" data-club-role="' + member.id + '" data-role="' + (member.role === 'officer' ? 'member' : 'officer') + '">' + (member.role === 'officer' ? 'Remove officer role' : 'Make officer') + '</button>' +
        '<button class="v6-btn" data-club-promote="' + member.id + '">Make leader</button>' : '') +
      (manager && member.id !== profile.id && member.id !== club.owner && (leader || member.role === 'member') ? '<button class="v6-btn" data-club-kick="' + member.id + '">Remove member</button>' : '') + '</div></article>').join('') +
    (manager ? '<h3>Membership requests</h3>' + (club.requests.map(member => '<article class="social-card"><span class="social-member-person">' + socialAvatar(member) + '<span><b>' + esc(member.name) + '</b><small>Membership applicant</small></span></span><div class="social-member-actions"><button class="v6-btn" data-club-accept="' + member.id + '">Accept</button><button class="v6-btn" data-club-decline="' + member.id + '">Decline</button></div></article>').join('') || '<p>No pending requests.</p>') : '') +
    activity + '<h3>Club board (' + club.messages.length + '/100 retained posts)</h3><div class="club-board">' + (board || '<p>No messages yet.</p>') + '</div>' +
    '<div class="social-form"><label><span data-club-composer-label>New message</span><textarea maxlength="280" data-club-message></textarea></label>' +
    '<button class="v6-btn" data-club-post>Post message</button><button class="v6-btn" data-club-compose-cancel hidden>Cancel reply / edit</button></div>' +
    '<button class="v6-btn" data-club-leave>Leave club</button>';
}
