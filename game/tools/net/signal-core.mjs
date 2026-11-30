// Co-op signalling: the smallest thing that lets two browsers find each other (research/coop/PROTO.md "Host and join").
// A room is a pair of mailboxes, host and guest, holding the WebRTC offer, answer and ICE candidates until the other
// side polls for them. Nothing else passes through it: once the data channels open, the game talks peer to peer.
// One pure handler, three hosts: the Vite dev and preview servers (vite.config.ts), a standalone node server
// (signal-server.mjs) and the Playwright co-op test, which answers the game's requests without opening a port.
//   POST /room                         -> { code }
//   POST /room/<code>/send?to=host     body: one JSON message -> {}
//   GET  /room/<code>/recv?as=guest&after=<n> -> { msgs: [...], next }
import { randomInt } from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I to misread
const ROOM_TTL_MS = 10 * 60 * 1000;
const MAX_ROOMS = 500;
const MAX_MESSAGES = 200;
const MAX_BODY = 16 * 1024;

export function createSignal(now = () => Date.now()) {
  const rooms = new Map();
  const sweep = () => {
    for (const [code, room] of rooms) if (now() - room.at > ROOM_TTL_MS) rooms.delete(code);
  };
  const newCode = () => {
    let code = "";
    for (let i = 0; i < 6; i++) code += ALPHABET[randomInt(ALPHABET.length)];
    return rooms.has(code) ? newCode() : code;
  };
  /** method, path (after the /signal prefix), the URL's search params, the raw body -> { status, body } */
  function handle(method, path, params, raw) {
    sweep();
    if (method === "POST" && path === "/room") {
      if (rooms.size >= MAX_ROOMS) return { status: 503, body: { error: "busy" } };
      const code = newCode();
      rooms.set(code, { at: now(), box: { host: [], guest: [] } });
      return { status: 200, body: { code } };
    }
    const m = /^\/room\/([A-Z0-9]{6})\/(send|recv)$/.exec(path);
    const room = m && rooms.get(m[1]);
    if (!room) return { status: 404, body: { error: "no such room" } };
    room.at = now();
    if (m[2] === "send" && method === "POST") {
      const to = params.get("to");
      if (to !== "host" && to !== "guest") return { status: 400, body: { error: "to?" } };
      if (raw.length > MAX_BODY) return { status: 413, body: { error: "too big" } };
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return { status: 400, body: { error: "json?" } };
      }
      const box = room.box[to];
      if (box.length >= MAX_MESSAGES) return { status: 429, body: { error: "full" } };
      box.push(msg);
      return { status: 200, body: {} };
    }
    if (m[2] === "recv" && method === "GET") {
      const as = params.get("as");
      if (as !== "host" && as !== "guest") return { status: 400, body: { error: "as?" } };
      const after = Number(params.get("after") ?? 0) || 0;
      const box = room.box[as];
      return { status: 200, body: { msgs: box.slice(after), next: box.length } };
    }
    return { status: 405, body: { error: "method" } };
  }
  return { handle };
}

/** a connect/Express-style middleware for the Vite servers (mounted at /signal) */
export function signalMiddleware(signal = createSignal()) {
  return (req, res) => {
    const url = new URL(req.url, "http://x");
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > MAX_BODY) req.destroy();
    });
    req.on("end", () => {
      const out = signal.handle(req.method, url.pathname, url.searchParams, raw);
      res.statusCode = out.status;
      res.setHeader("content-type", "application/json");
      res.setHeader("access-control-allow-origin", "*");
      res.end(JSON.stringify(out.body));
    });
  };
}
