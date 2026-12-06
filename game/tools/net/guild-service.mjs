import { randomBytes, randomUUID } from "node:crypto";

export function createGuildRoutes({ getData, userById, publicUser, failure, nameOf }) {
  const clubs = () => getData().guilds;
  const manager = (club, id) => club && (club.owner === id || club.officers.includes(id));
  const person = (id) => userById(id) ? publicUser(userById(id)) : { id, name: "Former member", online: false };
  const record = (club, kind, actor, at, target, detail) => {
    (club.activity ??= []).push({ id: randomUUID(), kind, actor, at, ...(target ? { target } : {}), ...(detail ? { detail } : {}) });
    club.activity = club.activity.slice(-100);
  };
  const visibility = (value) => {
    if (!["public", "private"].includes(value)) failure("Choose a public or private club.");
    return value;
  };
  const capacity = (value, members = 1) => {
    if (!Number.isInteger(value) || value < 2 || value > 100 || value < members)
      failure("Member limit must be 2–100 and cannot be below the current membership.");
    return value;
  };
  for (const club of Object.values(clubs())) {
    club.visibility = club.visibility === "public" ? "public" : "private";
    club.maxMembers = Math.max(club.members.length, Number.isInteger(club.maxMembers) ? club.maxMembers : 30);
    club.officers = (club.officers || []).filter(id => id !== club.owner && club.members.includes(id));
    club.messages.forEach((message, index) => { message.id ??= `legacy-${club.id}-${index}`; });
    club.activity = Array.isArray(club.activity) ? club.activity.slice(-100) : [];
  }
  const clearRequests = (id) => { for (const club of Object.values(clubs())) club.requests = club.requests.filter(member => member !== id); };
  function snapshot(user) {
    const club = clubs()[user.guild];
    if (!club || !club.members.includes(user.id)) return null;
    return { id: club.id, name: club.name, description: club.description, owner: club.owner,
      visibility: club.visibility, maxMembers: club.maxMembers,
      members: club.members.map(id => ({ ...person(id), role: id === club.owner ? "leader" : club.officers.includes(id) ? "officer" : "member" })),
      requests: manager(club, user.id) ? club.requests.map(person) : [],
      messages: club.messages.map(message => ({ ...message, from: person(message.from) })),
      announcement: club.announcement ? { ...club.announcement, from: person(club.announcement.from) } : null,
      activity: (club.activity ?? []).map(entry => ({ ...entry, actor: person(entry.actor), ...(entry.target ? { target: person(entry.target) } : {}) })),
    };
  }
  function handle(path, me, body, now) {
    const guild = clubs()[me.guild];
    const member = () => { if (!guild || !guild.members.includes(me.id)) failure("Join a club first.", 403); };
    const owner = () => { member(); if (guild.owner !== me.id) failure("Only the club leader can do this.", 403); };
    const manage = () => { member(); if (!manager(guild, me.id)) failure("Only leaders and officers can do this.", 403); };
    const otherMember = () => {
      const user = userById(body.id);
      if (!user || user.id === me.id || !guild.members.includes(user.id)) failure("Choose another current club member.");
      return user;
    };
    if (path === "/guild/create") {
      if (me.guild) failure("Leave your current club first.");
      if (Object.keys(clubs()).length >= 1000) failure("Club creation is temporarily unavailable.", 429);
      const name = nameOf(body.name, 30); if (name.length < 3) failure("Club names need at least 3 characters.");
      const mode = visibility(body.visibility ?? "private"), maxMembers = capacity(body.maxMembers ?? 30);
      let id; do { id = randomBytes(4).toString("hex").toUpperCase(); } while (clubs()[id]);
      clubs()[id] = { id, name, description: nameOf(body.description, 200), owner: me.id,
        visibility: mode, maxMembers, officers: [], members: [me.id], requests: [], messages: [] };
      me.guild = id; clearRequests(me.id);
      record(clubs()[id], "created", me.id, now);
    } else if (path === "/guild/settings") {
      owner();
      const name = nameOf(body.name, 30); if (name.length < 3) failure("Club names need at least 3 characters.");
      const mode = visibility(body.visibility), maxMembers = capacity(body.maxMembers, guild.members.length);
      Object.assign(guild, { name, description: nameOf(body.description, 200), visibility: mode, maxMembers });
      record(guild, "settings", me.id, now);
    } else if (path === "/guild/announcement") {
      manage();
      const text = nameOf(body.text, 500);
      guild.announcement = text ? { text, from: me.id, at: now } : null;
      record(guild, text ? "announcement" : "announcement-cleared", me.id, now);
    } else if (path === "/guild/join") {
      if (me.guild) failure("You already belong to a club.");
      const club = clubs()[String(body.code || "").trim().toUpperCase()];
      if (!club) failure("Club code not found.");
      if (club.members.length >= club.maxMembers) failure("This club is full.");
      if (Object.values(clubs()).some(entry => entry.id !== club.id && entry.requests.includes(me.id))) failure("Cancel your other pending club request first.");
      if (club.visibility === "public") { club.members.push(me.id); me.guild = club.id; clearRequests(me.id); record(club, "joined", me.id, now); }
      else if (!club.requests.includes(me.id)) {
        if (club.requests.length >= 100) failure("The membership request queue is full.");
        club.requests.push(me.id);
        record(club, "requested", me.id, now);
      }
    } else if (path === "/guild/cancel") {
      clearRequests(me.id);
    } else if (path === "/guild/respond") {
      manage(); const applicant = userById(body.id);
      if (!applicant || !guild.requests.includes(applicant.id)) failure("Membership request not found.");
      if (body.accept === true) {
        if (applicant.guild || guild.members.length >= guild.maxMembers) failure("The applicant joined another club or this club is full.");
        applicant.guild = guild.id; guild.members.push(applicant.id); clearRequests(applicant.id);
        record(guild, "approved", me.id, now, applicant.id);
      } else {
        guild.requests = guild.requests.filter(id => id !== applicant.id);
        record(guild, "declined", me.id, now, applicant.id);
      }
    } else if (path === "/guild/leave") {
      member();
      if (guild.owner === me.id && guild.members.length > 1) failure("Transfer leadership before leaving your club.");
      guild.members = guild.members.filter(id => id !== me.id); guild.officers = guild.officers.filter(id => id !== me.id); me.guild = null;
      record(guild, "left", me.id, now);
      if (!guild.members.length) delete clubs()[guild.id];
    } else if (path === "/guild/role") {
      owner(); const target = otherMember();
      if (!["officer", "member"].includes(body.role)) failure("Choose officer or member.");
      guild.officers = guild.officers.filter(id => id !== target.id);
      if (body.role === "officer") guild.officers.push(target.id);
      record(guild, "role", me.id, now, target.id, body.role);
    } else if (path === "/guild/leader") {
      owner(); const target = otherMember(); guild.owner = target.id;
      guild.officers = guild.officers.filter(id => id !== target.id);
      record(guild, "leader", me.id, now, target.id);
    } else if (path === "/guild/kick") {
      manage(); const target = otherMember();
      if (target.id === guild.owner || (guild.owner !== me.id && guild.officers.includes(target.id))) failure("Officers can remove ordinary members only.", 403);
      guild.members = guild.members.filter(id => id !== target.id); guild.officers = guild.officers.filter(id => id !== target.id); target.guild = null;
      record(guild, "removed", me.id, now, target.id);
    } else if (path === "/guild/message") {
      member(); const text = nameOf(body.text, 280); if (!text) failure("Write a message first.");
      let parentId = null;
      if (body.parentId) {
        const parent = guild.messages.find(message => message.id === body.parentId && !message.deleted);
        if (!parent) failure("This message is no longer available to reply to.");
        parentId = parent.parentId || parent.id;
      }
      guild.messages.push({ id: randomUUID(), from: me.id, text, at: now, parentId });
      guild.messages = guild.messages.slice(-100);
    } else if (path === "/guild/message/edit" || path === "/guild/message/delete") {
      member(); const message = guild.messages.find(entry => entry.id === body.id && !entry.deleted);
      if (!message) failure("Message not found.");
      if (path.endsWith("/edit")) {
        if (message.from !== me.id) failure("You can edit your own messages only.", 403);
        const text = nameOf(body.text, 280); if (!text) failure("Write a message first.");
        message.text = text; message.editedAt = now;
      } else {
        if (message.from !== me.id && !manager(guild, me.id)) failure("You can delete your own messages only.", 403);
        message.text = ""; message.deleted = true;
      }
    } else failure("Unknown club action.", 404);
  }
  return { handle, snapshot,
    directory: () => Object.values(clubs()).filter(club => club.visibility === "public").slice(0, 50)
      .map(club => ({ id: club.id, name: club.name, description: club.description, members: club.members.length, maxMembers: club.maxMembers })),
    requests: user => Object.values(clubs()).filter(club => club.requests.includes(user.id)).map(club => ({ id: club.id, name: club.name })),
  };
}
