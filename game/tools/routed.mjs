// Serve a production build to the Playwright tools without a port (the shared preview ports 5352-5359 are often all
// held by parallel workers). Preloaded with --import, it wraps chromium.launch so every page and context answers
// requests to BASE straight from the build folder DIST on disk; nothing listens on a socket.
//   DIST=/tmp/bv-build BASE=http://bv.invalid node --import ./tools/routed.mjs tools/uitest.mjs
import pw from "playwright-core";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const DIST = process.env.DIST,
  ORIGIN = process.env.BASE;
if (!DIST || !ORIGIN) throw new Error("routed.mjs needs DIST (a build folder) and BASE (the origin the tools load)");
const fetchNetwork = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== ORIGIN) return fetchNetwork(input, init);
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  try {
    return new Response(await readFile(join(DIST, rel.endsWith("/") ? rel + "index.html" : rel)));
  } catch {
    return new Response("not found", { status: 404 });
  }
};
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".ktx2": "image/ktx2",
  ".wasm": "application/wasm",
};
async function serve(route) {
  const u = new URL(route.request().url()),
    rel = normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, "");
  const file = join(DIST, rel.endsWith("/") ? rel + "index.html" : rel);
  try {
    await route.fulfill({ body: await readFile(file), contentType: MIME[extname(file)] ?? "application/octet-stream" });
  } catch {
    await route.fulfill({ status: 404, body: "not found" });
  }
}
const launch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (...args) => {
  const b = await launch(...args),
    newPage = b.newPage.bind(b),
    newContext = b.newContext.bind(b);
  b.newPage = async (o) => {
    const p = await newPage(o);
    await p.route(ORIGIN + "/**", serve);
    return p;
  };
  b.newContext = async (o) => {
    const c = await newContext(o);
    await c.route(ORIGIN + "/**", serve);
    return c;
  };
  return b;
};
