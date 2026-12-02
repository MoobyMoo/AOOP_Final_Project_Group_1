// A standalone co-op signalling server (tools/net/signal-core.mjs), for playing from a build that no Vite server
// serves: node tools/net/signal-server.mjs [port] (default 5359), then open the game with ?signal=http://<host>:<port>.
// The dev server (npm run dev) already answers /signal itself, so a LAN or Tailscale playtest needs nothing else.
import { createServer } from "node:http";
import { signalMiddleware } from "./signal-core.mjs";
import { socialMiddleware } from "./social-service.mjs";

const port = Number(process.argv[2] ?? 5359);
if (port === 5318) throw new Error("5318 is the review server's port");
const handle = signalMiddleware();
const social = socialMiddleware();
createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST",
      "access-control-allow-headers": "content-type, authorization",
    });
    return res.end();
  }
  if (req.url?.startsWith("/social/")) { req.url = req.url.slice("/social".length); return social(req, res); }
  if (!req.url?.startsWith("/signal/")) {
    res.statusCode = 404;
    return res.end();
  }
  req.url = req.url.slice("/signal".length);
  handle(req, res);
}).listen(port, () => console.log(`co-op signalling on http://localhost:${port}/signal`));
