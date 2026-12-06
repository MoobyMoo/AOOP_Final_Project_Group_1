import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSocialService } from "./social-service.mjs";

function fixture(run) {
  const folder = mkdtempSync(join(tmpdir(), "bv-guild-test-")), file = join(folder, "state.json");
  let service = createSocialService(file), counter = 0;
  const request = (user, path, body, status = 200) => {
    const result = service.handle(body === undefined ? "GET" : "POST", path, user ? `Bearer ${user.token}` : "", body, `test-${counter++}`);
    assert.equal(result.status, status, `${path}: ${JSON.stringify(result.body)}`);
    return result.body;
  };
  const register = name => request(null, "/profiles", { name });
  try { run({ file, request, register, restart: () => { service = createSocialService(file); } }); }
  finally { rmSync(file, { force: true }); rmSync(file + ".tmp", { force: true }); rmdirSync(folder); }
}

test("club audit records actors and targets, rejects unauthorized changes and survives restart", () => fixture(({ request, register, restart, file }) => {
  const leader = register("Leader"), officer = register("Officer"), member = register("Member"), applicant = register("Applicant"), stranger = register("Stranger");
  const id = request(leader, "/guild/create", { name: "Audit Crew", visibility: "public" }).guild;
  for (const user of [officer, member]) request(user, "/guild/join", { code: id });
  request(leader, "/guild/role", { id: officer.id, role: "officer" });
  const before = request(leader, "/me").guildInfo.activity.length;
  request(member, "/guild/role", { id: officer.id, role: "member" }, 403);
  assert.equal(request(leader, "/me").guildInfo.activity.length, before, "rejected action must not enter the audit log");
  request(leader, "/guild/settings", { name: "Audit Crew", visibility: "private", maxMembers: 10 });
  request(applicant, "/guild/join", { code: id });
  request(officer, "/guild/respond", { id: applicant.id, accept: true });
  request(applicant, "/guild/leave", {});
  request(officer, "/guild/kick", { id: member.id });
  request(leader, "/guild/leader", { id: officer.id });
  restart();
  const log = request(leader, "/me").guildInfo.activity;
  assert.deepEqual(log.map(entry => entry.kind), ["created", "joined", "joined", "role", "settings", "requested", "approved", "left", "removed", "leader"]);
  assert.equal(log[6].actor.id, officer.id); assert.equal(log[6].target.id, applicant.id);
  assert.equal(log.at(-1).actor.id, leader.id); assert.equal(log.at(-1).target.id, officer.id);
  assert.equal(request(stranger, "/me").guildInfo, null, "outsiders must not receive a private club audit log");
  for (let i = 0; i < 102; i++) request(officer, "/guild/announcement", { text: `Notice ${i}` });
  const retained = request(officer, "/me").guildInfo.activity;
  assert.equal(retained.length, 100); assert.equal(new Set(retained.map(entry => entry.id)).size, 100);
  const data = JSON.parse(readFileSync(file, "utf8")); delete data.guilds[id].activity;
  writeFileSync(file, JSON.stringify(data)); restart();
  assert.deepEqual(request(leader, "/me").guildInfo.activity, [], "legacy clubs must start with an honest empty log");
}));

test("pinned announcements require club managers and persist separately from board messages", () => fixture(({ request, register, restart }) => {
  const leader = register("Leader"), officer = register("Officer"), member = register("Member"), outsider = register("Outsider");
  const id = request(leader, "/guild/create", { name: "Notice Crew", visibility: "public" }).guild;
  for (const user of [officer, member]) request(user, "/guild/join", { code: id });
  request(leader, "/guild/role", { id: officer.id, role: "officer" });
  request(outsider, "/guild/announcement", { text: "Not allowed" }, 403);
  request(member, "/guild/announcement", { text: "Not allowed" }, 403);
  const notice = request(officer, "/guild/announcement", { text: "Bring radio parts to the vault." }).guildInfo.announcement;
  assert.equal(notice.from.id, officer.id); assert.equal(notice.text, "Bring radio parts to the vault.");
  request(member, "/guild/message", { text: "Board message" });
  restart();
  const club = request(member, "/me").guildInfo;
  assert.equal(club.announcement.text, notice.text); assert.equal(club.messages.length, 1);
  assert.equal(request(outsider, "/me").guildInfo, null);
  assert.equal(request(leader, "/guild/announcement", { text: "" }).guildInfo.announcement, null);
}));

test("private membership, capacity and role boundaries are enforced by the service", () => fixture(({ request, register }) => {
  const leader = register("Leader"), officer = register("Officer"), peer = register("Peer"), member = register("Member"), applicant = register("Applicant");
  const club = request(leader, "/guild/create", { name: "Private Crew", visibility: "private", maxMembers: 4 }).guildInfo;
  for (const user of [officer, peer, member, applicant]) {
    const pending = request(user, "/guild/join", { code: club.id });
    assert.equal(pending.guildInfo, null); assert.equal(pending.guildRequests[0].id, club.id);
  }
  for (const user of [officer, peer, member]) request(leader, "/guild/respond", { id: user.id, accept: true });
  request(leader, "/guild/role", { id: officer.id, role: "officer" });
  request(leader, "/guild/role", { id: peer.id, role: "officer" });
  assert.equal(request(member, "/me").guildInfo.requests.length, 0);
  assert.equal(request(officer, "/me").guildInfo.requests[0].id, applicant.id);
  assert.equal(request(applicant, "/me").publicGuilds.length, 0);
  for (const [path, body] of [
    ["/guild/respond", { id: applicant.id, accept: true }], ["/guild/kick", { id: peer.id }],
    ["/guild/role", { id: peer.id, role: "member" }], ["/guild/leader", { id: peer.id }],
    ["/guild/settings", { name: "Hacked", visibility: "public", maxMembers: 100 }],
  ]) request(member, path, body, 403);
  request(officer, "/guild/kick", { id: peer.id }, 403);
  request(officer, "/guild/kick", { id: leader.id }, 403);
  request(officer, "/guild/role", { id: member.id, role: "officer" }, 403);
  request(officer, "/guild/respond", { id: applicant.id, accept: true }, 400);
  assert.equal(request(officer, "/me").guildInfo.requests.length, 1, "failed approval preserves the request");
  request(officer, "/guild/kick", { id: member.id });
  request(officer, "/guild/respond", { id: applicant.id, accept: true });
  request(leader, "/guild/settings", { name: "Private Crew", visibility: "public", maxMembers: 3 }, 400);
  assert.equal(request(leader, "/me").guildInfo.maxMembers, 4, "invalid settings roll back");
  request(leader, "/guild/settings", { name: "Open Crew", visibility: "public", maxMembers: 5 });
  assert.equal(request(member, "/me").publicGuilds[0].id, club.id);
  const joined = request(member, "/guild/join", { code: club.id });
  assert.equal(joined.guildInfo.members.length, 5); assert.equal(joined.guildRequests.length, 0);
  request(leader, "/guild/leave", {}, 400);
  request(leader, "/guild/leader", { id: officer.id });
  assert.equal(request(officer, "/me").guildInfo.members.find(user => user.id === officer.id).role, "leader");
  request(leader, "/guild/settings", { name: "Wrong", visibility: "private", maxMembers: 10 }, 403);
  request(leader, "/guild/leave", {});
  assert.equal(request(leader, "/me").guildInfo, null);
}));

test("board authoring and moderation preserve replies and survive service restart", () => fixture(({ request, register, restart }) => {
  const leader = register("Leader"), officer = register("Officer"), author = register("Author"), stranger = register("Stranger");
  const id = request(leader, "/guild/create", { name: "Board Crew", visibility: "public", maxMembers: 10 }).guild;
  for (const user of [officer, author]) request(user, "/guild/join", { code: id });
  request(leader, "/guild/role", { id: officer.id, role: "officer" });
  const root = request(author, "/guild/message", { text: "Original post" }).guildInfo.messages[0].id;
  const reply = request(officer, "/guild/message", { text: "Reply", parentId: root }).guildInfo.messages[1].id;
  request(leader, "/guild/message/edit", { id: root, text: "Wrong author" }, 403);
  request(stranger, "/guild/message/delete", { id: root }, 403);
  request(author, "/guild/message/delete", { id: reply }, 403);
  request(author, "/guild/message/edit", { id: root, text: "Edited post" });
  request(author, "/guild/message", { text: "Wrong parent", parentId: "outside-club" }, 400);
  request(officer, "/guild/message/delete", { id: root });
  let messages = request(author, "/me").guildInfo.messages;
  assert.equal(messages[0].text, ""); assert.equal(messages[0].deleted, true); assert.equal(messages[1].parentId, root);
  request(author, "/guild/message", { text: "Late reply", parentId: root }, 400);
  restart(); messages = request(author, "/me").guildInfo.messages;
  assert.equal(messages[0].deleted, true); assert.equal(messages[1].text, "Reply");
  for (let i = 0; i < 101; i++) request(author, "/guild/message", { text: `Post ${i}` });
  assert.equal(request(author, "/me").guildInfo.messages.length, 100);
  request(leader, "/guild/kick", { id: officer.id });
  request(officer, "/guild/message/delete", { id: reply }, 403);
}));

test("legacy clubs retain approval mode, capacity, members and messages", () => fixture(({ request, register, file, restart }) => {
  const leader = register("Legacy Leader");
  const clubId = request(leader, "/guild/create", { name: "Legacy Crew" }).guild;
  const data = JSON.parse(readFileSync(file, "utf8")), club = data.guilds[clubId];
  delete club.visibility; delete club.maxMembers; delete club.officers;
  club.messages = [{ from: leader.id, text: "Old board post", at: 123 }, { from: "REMOVED", text: "Former member post", at: 124 }];
  writeFileSync(file, JSON.stringify(data)); restart();
  const migrated = request(leader, "/me").guildInfo;
  assert.equal(migrated.visibility, "private"); assert.equal(migrated.maxMembers, 30);
  assert.equal(migrated.members[0].role, "leader"); assert.equal(migrated.messages[1].from.name, "Former member");
  assert.equal(migrated.messages[0].text, "Old board post");
  request(leader, "/guild/message/edit", { id: migrated.messages[0].id, text: "Updated old post" });
  restart(); assert.equal(request(leader, "/me").guildInfo.messages[0].text, "Updated old post");
}));
