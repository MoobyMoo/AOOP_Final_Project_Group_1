import type { SocialPlayer } from "../net/social-api";
const esc = (text: string) => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function identitySeed(id: string) {
  let seed = 2166136261;
  for (const ch of id) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  return seed >>> 0;
}
export function socialAvatar(person: Pick<SocialPlayer, "id" | "name">) {
  const seed = identitySeed(person.id);
  const coats = ["#995e43", "#bd8c60", "#d5ae7e", "#646270", "#aa7353"];
  const colors = ["#53768a", "#7b6797", "#657c55", "#a27353", "#467f7b"];
  const fur = coats[seed % coats.length], accent = colors[(seed >>> 4) % colors.length];
  const hats = [
    `<path d="M16 22q0-12 16-12t16 12H16Zm-4 0h40" fill="${accent}" stroke="#192b33" stroke-width="2"/>`,
    `<path d="M19 20v-9h26v9M13 21h38" fill="#334656" stroke="#d8b66d" stroke-width="2"/>`,
    `<path d="M15 22q2-17 17-17t17 17Z" fill="${accent}"/><path d="M15 19h34" stroke="#d9c57f" stroke-width="4"/>`,
    `<path d="M18 20q14-12 28 0l-2 5-12-4-12 4z" fill="#c38154"/><path d="m43 19 12 8-13-2" fill="#c38154"/>`,
  ];
  const glasses = (seed >>> 8) % 3 === 0 ? '<path d="M20 31h10v7H20zm14 0h10v7H34zM30 33h4" fill="#344452" stroke="#e4c992" stroke-width="1.5"/>' : '<circle cx="25" cy="33" r="2.4" fill="#25313b"/><circle cx="39" cy="33" r="2.4" fill="#25313b"/>';
  return `<span class="social-avatar"><svg class="social-avatar-art" viewBox="0 0 64 64" role="img" aria-label="${esc(person.name)} avatar">` +
    `<rect x="1" y="1" width="62" height="62" rx="16" fill="${accent}"/><path d="M8 64q1-17 24-17t24 17" fill="#263d4b"/>` +
    `<circle cx="13" cy="33" r="8" fill="${fur}"/><circle cx="51" cy="33" r="8" fill="${fur}"/><circle cx="13" cy="33" r="4" fill="#e8b890"/><circle cx="51" cy="33" r="4" fill="#e8b890"/>` +
    `<ellipse cx="32" cy="33" rx="20" ry="22" fill="${fur}"/><path d="M16 33q0-14 16-7 16-7 16 7v7q-2 15-16 15T16 40Z" fill="#efd0a3"/>` + glasses +
    `<ellipse cx="32" cy="42" rx="3" ry="2" fill="#83573d"/><path d="M26 47q6 5 12 0" fill="none" stroke="#83573d" stroke-width="2" stroke-linecap="round"/>${hats[(seed >>> 12) % hats.length]}</svg></span>`;
}
export function socialStatusIcon(kind: "online" | "offline" | "invite") {
  const shape = kind === "online" ? '<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>'
    : kind === "offline" ? '<circle cx="12" cy="12" r="9"/><path d="M9 8v8m6-8v8"/>'
    : '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6M16 3l3-2"/>';
  return `<svg class="social-status-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
}
export const socialPresence = (online: boolean) => `<span class="social-presence ${online ? "online" : "offline"}">${socialStatusIcon(online ? "online" : "offline")}${online ? "Online" : "Offline"}</span>`;
export function clubBadge(club: { id: string; name: string }, size = 64) {
  const seed = identitySeed(club.id), color = ["#dbb866", "#85b9ba", "#ab9cda", "#94ba83", "#d69e78"][seed % 5];
  const symbols = [
    '<circle cx="32" cy="29" r="12"/><path d="m37 20-2 12-11 7 4-13z"/>',
    '<path d="M32 17v27m-11-7q11 15 22 0M21 37l-1 6m23-6 1 6M25 24h14"/><circle cx="32" cy="15" r="4"/>',
    '<path d="M19 37q0-19 26-21 0 27-22 28M23 42l16-19"/>',
    '<path d="m18 40 10-19 7 11 6-7 8 15zM24 29l5 3 5-2"/>',
  ];
  const rim = (seed >>> 5) % 2 ? '<path d="M32 3 57 13v21c0 14-25 27-25 27S7 48 7 34V13Z"/>' : '<path d="m32 3 25 13v30L32 61 7 46V16Z"/>';
  return `<svg class="club-badge" width="${size}" height="${size}" viewBox="0 0 64 64" role="img" aria-label="${esc(club.name)} club badge"><g fill="#1a3041" stroke="${color}" stroke-width="2.5" stroke-linejoin="round">${rim}</g><g fill="${color}22" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${symbols[(seed >>> 8) % symbols.length]}</g><path d="m17 49 15 7 15-7" fill="none" stroke="${color}" stroke-width="2"/></svg>`;
}
export function clubRoleBadge(role: string) {
  const leader = role === "leader", officer = role === "officer";
  const shape = leader ? '<path d="m3 7 5 5 4-8 4 8 5-5-2 13H5Z"/>'
    : officer ? '<path d="m12 2 9 4v6c0 6-9 10-9 10S3 18 3 12V6Z"/><path d="m7 12 3 3 7-7"/>'
    : '<circle cx="12" cy="8" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>';
  const label = leader ? "Leader" : officer ? "Officer" : "Member";
  return `<span class="club-role-badge ${leader ? "leader" : officer ? "officer" : "member"}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">${shape}</svg>${label}</span>`;
}
export function clubVisibilityBadge(visibility: string) {
  const privateClub = visibility === "private";
  const shape = privateClub ? '<rect x="5" y="10" width="14" height="12" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v3"/>'
    : '<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12h20"/>';
  return `<span class="club-visibility-badge" title="${privateClub ? "Leader or officer approval required" : "Join immediately while space is available"}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8">${shape}</svg>${privateClub ? "Private · approval" : "Public · open membership"}</span>`;
}
