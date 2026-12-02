import { randomBytes, createHash } from "node:crypto";
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createSupplyRoutes } from "./supply-service.mjs";

const digest = (token) => createHash("sha256").update(token).digest("hex");
const code = (bytes = 5) => randomBytes(bytes).toString("hex").toUpperCase();
const failure = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const nameOf = (text, max = 24) => typeof text === "string" ? text.trim().replace(/[\u0000-\u001f]/g, "").slice(0, max) : "";

export function createSocialService(file = resolve(process.env.BV_SOCIAL_FILE || ".social/state.json")) {
  let data = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { v: 1, users: {}, guilds: {} };
  if (data.v !== 1 || !data.users || !data.guilds) throw new Error("Unsupported social database");
  const limits = new Map();
  function persist() {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file + ".tmp", JSON.stringify(data));
    renameSync(file + ".tmp", file);
  }
  const publicUser = (user) => ({ id: user.id, name: user.name, online: Date.now() - (user.seen || 0) < 45000 });
  const userById = (id) => data.users[String(id || "").toUpperCase()];
  const supplies = createSupplyRoutes({ getData: () => data, userById, publicUser, failure });
  const authenticate = (authorization) => {
    const token = /^Bearer ([a-f0-9]{64})$/i.exec(authorization || "")?.[1];
    const hash = token && digest(token);
    const user = hash && Object.values(data.users).find((entry) => entry.secretHash === hash);
    if (!user) failure("Create or reconnect your social profile first.", 401);
    user.seen = Date.now();
    return user;
  };
  function snapshot(user) {
    const guild = data.guilds[user.guild];
    return {
      ...publicUser(user), friends: user.friends.map(userById).filter(Boolean).map(publicUser),
      incoming: user.incoming.map(userById).filter(Boolean).map(publicUser),
      outgoing: user.outgoing.map(userById).filter(Boolean).map(publicUser),
      invites: (user.invites || []).filter((invite) => Date.now() - invite.at < 600000)
        .map((invite) => ({ ...invite, from: publicUser(userById(invite.from)) })),
      guild: user.guild || null,
      supplies: supplies.snapshot(user),
      guildInfo: guild ? {
        id: guild.id, name: guild.name, description: guild.description, owner: guild.owner,
        members: guild.members.map(userById).filter(Boolean).map(publicUser),
        requests: guild.owner === user.id ? guild.requests.map(userById).filter(Boolean).map(publicUser) : [],
        messages: guild.messages.map((message) => ({ ...message, from: publicUser(userById(message.from)) })),
      } : null,
      guildRequests: Object.values(data.guilds).filter((club) => club.requests.includes(user.id)).map((club) => ({ id: club.id, name: club.name })),
    };
  }
  function handle(method, path, authorization, body = {}, address = "local") {
    let before;
    try {
      if (method === "GET" && path === "/health") return { status: 200, body: { ok: true } };
      const now = Date.now();
      for (const [key, bucket] of limits) if (now - bucket.at > 60000) limits.delete(key);
      const bucket = limits.get(address) || { at: now, count: 0, registrations: 0 };
      limits.set(address, bucket);
      if (++bucket.count > 90) failure("Too many requests. Try again in a minute.", 429);
      if (!body || typeof body !== "object" || Array.isArray(body)) failure("Expected a JSON object.");
      if (method === "POST") before = structuredClone(data);
      if (method === "POST" && path === "/profiles") {
        if (++bucket.registrations > 5 || Object.keys(data.users).length >= 5000) failure("Profile creation is temporarily unavailable.", 429);
        const name = nameOf(body.name);
        if (!name) failure("Choose a display name.");
        let id = code(); while (data.users[id]) id = code();
        const token = randomBytes(32).toString("hex");
        const user = { id, name, secretHash: digest(token), friends: [], incoming: [], outgoing: [], invites: [], guild: null, seen: now };
        data.users[id] = user; persist();
        return { status: 200, body: { id, token, profile: snapshot(user) } };
      }
      const me = authenticate(authorization);
      let extra = {};
      if (method === "GET" && path === "/me") return { status: 200, body: snapshot(me) };
      if (method !== "POST") failure("Unknown social action.", 404);
      if (path === "/profile") {
        const name = nameOf(body.name); if (!name) failure("Choose a display name."); me.name = name;
      } else if (path === "/friends/request") {
        const friend = userById(body.code);
        if (!friend || friend.id === me.id) failure("Enter another player's valid friend code.");
        if (me.friends.length >= 100 || friend.incoming.length >= 100) failure("The friend list or request queue is full.");
        if (me.friends.includes(friend.id)) failure("This player is already your friend.");
        if (!me.outgoing.includes(friend.id)) me.outgoing.push(friend.id);
        if (!friend.incoming.includes(me.id)) friend.incoming.push(me.id);
      } else if (path === "/friends/respond") {
        const friend = userById(body.id);
        if (!friend || !me.incoming.includes(friend.id)) failure("This request is no longer available.");
        if (body.accept === true && (me.friends.length >= 100 || friend.friends.length >= 100)) failure("A friend list is full.");
        me.incoming = me.incoming.filter((id) => id !== friend.id); friend.outgoing = friend.outgoing.filter((id) => id !== me.id);
        if (body.accept === true) {
          if (!me.friends.includes(friend.id)) me.friends.push(friend.id);
          if (!friend.friends.includes(me.id)) friend.friends.push(me.id);
          me.outgoing = me.outgoing.filter((id) => id !== friend.id); friend.incoming = friend.incoming.filter((id) => id !== me.id);
        }
      } else if (path === "/friends/remove") {
        const friend = userById(body.id); if (!friend) failure("Player not found.");
        me.friends = me.friends.filter((id) => id !== friend.id); friend.friends = friend.friends.filter((id) => id !== me.id);
      } else if (path === "/party/invite") {
        const friend = userById(body.id);
        if (!friend || !me.friends.includes(friend.id)) failure("Only accepted friends can receive an invite.");
        if (!/^[A-Z2-9]{6}$/.test(body.code || "")) failure("Host a co-op room before inviting a friend.");
        friend.invites = (friend.invites || []).filter((invite) => invite.from !== me.id && now - invite.at < 600000).slice(-9);
        friend.invites.push({ from: me.id, code: body.code, at: now });
      } else if (path.startsWith("/supplies/")) {
        extra = supplies.handle(path, me, body, now);
      } else if (path.startsWith("/guild/")) {
        const guild = data.guilds[me.guild];
        const owner = () => { if (!guild || guild.owner !== me.id) failure("Only the club leader can do this.", 403); };
        if (path === "/guild/create") {
          if (me.guild) failure("Leave your current club first.");
          if (Object.keys(data.guilds).length >= 1000) failure("Club creation is temporarily unavailable.", 429);
          const name = nameOf(body.name, 30); if (name.length < 3) failure("Club names need at least 3 characters.");
          let id = code(4); while (data.guilds[id]) id = code(4);
          data.guilds[id] = { id, name, description: nameOf(body.description, 200), owner: me.id, members: [me.id], requests: [], messages: [] };
          me.guild = id;
          for (const club of Object.values(data.guilds)) club.requests = club.requests.filter((id) => id !== me.id);
        } else if (path === "/guild/join") {
          if (me.guild) failure("You already belong to a club.");
          const club = data.guilds[String(body.code || "").toUpperCase()];
          if (!club) failure("Club code not found.");
          if (club.members.length >= 30 || club.requests.length >= 100) failure("This club is full.");
          if (Object.values(data.guilds).some((entry) => entry.requests.includes(me.id))) failure("You already have a pending club request.");
          club.requests.push(me.id);
        } else if (path === "/guild/cancel") {
          for (const club of Object.values(data.guilds)) club.requests = club.requests.filter((id) => id !== me.id);
        } else if (path === "/guild/respond") {
          owner(); const applicant = userById(body.id);
          if (!applicant || !guild.requests.includes(applicant.id)) failure("Membership request not found.");
          if (body.accept === true) {
            if (applicant.guild || guild.members.length >= 30) failure("The applicant has joined another club or this club is full.");
            applicant.guild = guild.id; guild.members.push(applicant.id);
            for (const club of Object.values(data.guilds)) club.requests = club.requests.filter((id) => id !== applicant.id);
          } else guild.requests = guild.requests.filter((id) => id !== applicant.id);
        } else if (path === "/guild/leave") {
          if (!guild) failure("You are not in a club.");
          if (guild.owner === me.id && guild.members.length > 1) failure("Transfer leadership before leaving your club.");
          guild.members = guild.members.filter((id) => id !== me.id); me.guild = null;
          if (!guild.members.length) delete data.guilds[guild.id];
        } else if (path === "/guild/kick" || path === "/guild/leader") {
          owner(); const member = userById(body.id);
          if (!member || member.id === me.id || !guild.members.includes(member.id)) failure("Choose another current club member.");
          if (path === "/guild/leader") guild.owner = member.id;
          else { guild.members = guild.members.filter((id) => id !== member.id); member.guild = null; }
        } else if (path === "/guild/message") {
          if (!guild) failure("Join a club before posting.");
          const text = nameOf(body.text, 280); if (!text) failure("Write a message first.");
          guild.messages.push({ from: me.id, text, at: now }); guild.messages = guild.messages.slice(-30);
        } else failure("Unknown club action.", 404);
      } else failure("Unknown social action.", 404);
      persist();
      return { status: 200, body: { ...snapshot(me), ...extra } };
    } catch (error) {
      if (before) data = before;
      return { status: error.status || 500, body: { error: error.status ? error.message : "The social service could not save this change." } };
    }
  }
  return { handle };
}

export function socialMiddleware(service = createSocialService()) {
  return (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type, authorization");
    res.setHeader("cache-control", "no-store");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    let raw = "", tooLarge = false;
    req.on("data", (chunk) => { raw += chunk; if (raw.length > 32768) { tooLarge = true; res.writeHead(413); res.end(); req.destroy(); } });
    req.on("end", () => {
      if (tooLarge) return;
      let body = {};
      try { if (raw) body = JSON.parse(raw); } catch { res.writeHead(400); return res.end(JSON.stringify({ error: "Invalid JSON." })); }
      const url = new URL(req.url, "http://localhost");
      const out = service.handle(req.method, url.pathname, req.headers.authorization, body, req.socket.remoteAddress);
      res.writeHead(out.status, { "content-type": "application/json" }); res.end(JSON.stringify(out.body));
    });
  };
}
