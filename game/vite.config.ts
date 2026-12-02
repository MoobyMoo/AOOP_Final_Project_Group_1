// Dev server: also accepts play logs from human playtests (POST /__playlog) and saves them to playlogs/, and answers
// co-op signalling at /signal (tools/net/signal-core.mjs), so Host and Join work on any dev or preview server.
import { defineConfig } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import { signalMiddleware } from "./tools/net/signal-core.mjs";
import { socialMiddleware } from "./tools/net/social-service.mjs";

export default defineConfig({
  // Moo reviews from a Mac over Tailscale at http://lab-pc:5318. Vite's DNS-rebinding guard answers 403 to any host
  // name it doesn't know (IP addresses pass), so name this machine: the MagicDNS short name and the full tailnet name.
  server: { allowedHosts: ["lab-pc", "lab-pc.tail22aad9.ts.net"] },
  build: { rollupOptions: { input: { game: "game.html", index: "index.html" } } },
  plugins: [
    {
      name: "coop-signal",
      configureServer(server) {
        server.middlewares.use("/signal", signalMiddleware());
        server.middlewares.use("/social", socialMiddleware());
      },
      configurePreviewServer(server) {
        server.middlewares.use("/signal", signalMiddleware());
        server.middlewares.use("/social", socialMiddleware());
      },
    },
    {
      name: "playlog",
      configureServer(server) {
        server.middlewares.use("/__playlog", (req, res) => {
          if (req.method !== "POST") {
            res.statusCode = 405;
            return res.end();
          }
          let body = "";
          req.on("data", (c) => {
            body += c;
            if (body.length > 200_000) req.destroy();
          });
          req.on("end", () => {
            try {
              const j = JSON.parse(body);
              const id =
                String(j.id ?? "x")
                  .replace(/[^a-z0-9]/gi, "")
                  .slice(0, 12) || "x";
              mkdirSync("playlogs", { recursive: true });
              writeFileSync(`playlogs/${j.started?.slice(0, 10) ?? "day"}_${id}.json`, JSON.stringify(j, null, 1));
              res.statusCode = 204;
            } catch {
              res.statusCode = 400;
            }
            res.end();
          });
        });
      },
    },
  ],
});
