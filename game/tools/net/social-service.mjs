import { randomBytes, createHash } from "node:crypto";
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createSupplyRoutes } from "./supply-service.mjs";
import { createGuildRoutes } from "./guild-service.mjs";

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
  const guilds = createGuildRoutes({ getData: () => data, userById, publicUser, failure, nameOf });
  const authenticate = (authorization) => {
    const token = /^Bearer ([a-f0-9]{64})$/i.exec(authorization || "")?.[1];
    const hash = token && digest(token);
    const user = hash && Object.values(data.users).find((entry) => entry.secretHash === hash);
    if (!user) failure("Create or reconnect your social profile first.", 401);
    user.seen = Date.now();
    return user;
  };
  function snapshot(user) {
    return {
      ...publicUser(user), friends: user.friends.map(userById).filter(Boolean).map(publicUser),
      incoming: user.incoming.map(userById).filter(Boolean).map(publicUser),
      outgoing: user.outgoing.map(userById).filter(Boolean).map(publicUser),
      invites: (user.invites || []).filter((invite) => Date.now() - invite.at < 600000)
        .map((invite) => ({ ...invite, from: publicUser(userById(invite.from)) })),
      guild: user.guild || null,
      supplies: supplies.snapshot(user),
      guildInfo: guilds.snapshot(user),
      guildRequests: guilds.requests(user),
      publicGuilds: !user.guild ? guilds.directory() : [],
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
        guilds.handle(path, me, body, now);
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
