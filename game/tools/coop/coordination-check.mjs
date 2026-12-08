// Focused two-player coverage for cargo, signals, independent settlement and disconnection recovery.
// Run from game/: node tools/coop/coordination-check.mjs. Uses only a temporary loopback server.
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { enterFreshVault, stepIntoOpenExit } from "../test-helpers.mjs";
const server = await createServer({ server: { host: "127.0.0.1", port: 4190, strictPort: true }, logLevel: "error" });
const base = "http://127.0.0.1:4190";
let browser, checks = 0;
const assert = (v, message) => { if (!v) throw Error(message); checks++; console.log(`PASS ${message}`); };
const wait = (p, fn, arg, timeout = 30000) => p.waitForFunction(fn, arg, { timeout });
try {
  await server.listen();
  browser = await chromium.launch({ ...(process.platform === "win32" ? { channel: "chrome" } : {}), args: ["--enable-unsafe-swiftshader", "--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const pages = [], errors = [];
  for (let i=0;i<2;i++) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage(); page.on("pageerror",e=>errors.push(e.message));
    await enterFreshVault(page,base,`${base}/game.html?dev&notutorial&gfx=low&peace=1`);
    pages.push(page);
  }
  const [host,guest]=pages;
  await host.evaluate(()=>{ void window.__coop.host(); });
  await wait(host,()=>!!window.__coop.debug().code);
  const code=await host.evaluate(()=>window.__coop.debug().code);
  await guest.evaluate(code=>window.__coop.join(code),code);
  await Promise.all(pages.map(p=>wait(p,()=>window.__coop.debug().state==="connected")));
  assert(true,"two independent characters connect over local WebRTC");
  async function launch() {
    await host.evaluate(()=>window.__g.home.act("dest:beach"));
    await host.waitForSelector('[data-a="launch:beach"]');await host.click('[data-a="launch:beach"]');
    await Promise.all(pages.map(p=>wait(p,()=>window.__G.scene==="raid")));
    await Promise.all(pages.map(p=>wait(p,()=>window.__g.G.players.length===2)));
  }
  const inventory=p=>p.evaluate(()=>window.__G.pack.slice().sort());
  async function exit(p,isGuest) {
    await stepIntoOpenExit(p,(x,z)=>p.evaluate(([x,z,isGuest])=>isGuest?window.__coop.debug().teleport(x,z):window.__g.tp(x,z),[x,z,isGuest]));
  }
  await launch();
  await guest.evaluate(()=>window.__ui.give("launch_engine"));
  await wait(host,()=>document.querySelector("[data-crew-cargo]")?.textContent.includes("heavy engine"));
  assert(true,"engine cargo reaches the partner's coordination panel");
  await host.evaluate(async()=>{const {sendCrewPing}=await import('/src/game/net/coop.ts');sendCrewPing("rally");});
  await wait(guest,async()=>{const {crewPingMark}=await import('/src/game/net/crew-tactics.ts');return crewPingMark()[0]?.name==="Rally";});
  assert(true,"rally signal crosses the real connection");
  await guest.evaluate(async()=>{const {sendCrewPing}=await import('/src/game/net/coop.ts');sendCrewPing("help");});
  await wait(host,async()=>{const {crewPingMark}=await import('/src/game/net/crew-tactics.ts');return crewPingMark()[0]?.name==="Help";});
  assert(true,"help signal crosses in the opposite direction");
  const carried=await inventory(guest);assert(carried.some(i=>i.startsWith("launch_engine")),"signals leave real cargo untouched");
  await exit(host,false);await wait(host,()=>!window.__G.alive);
  assert(await host.evaluate(()=>window.__G.scene==="raid"),"host waits for the guest after extracting");
  await exit(guest,true);await Promise.all(pages.map(p=>wait(p,()=>window.__G.scene==="bunker")));
  const first=await Promise.all(pages.map(p=>p.evaluate(()=>window.__G.save.settlements.at(-1))));
  assert(first[1].kept.some(i=>i.startsWith("launch_engine"))&&!first[0].kept.some(i=>i.startsWith("launch_engine")),"only the cargo owner receives the extracted engine");
  assert(first.every(r=>["hatch","tube"].includes(r.reason)),"each character settles a successful extraction");
  await launch();await guest.evaluate(()=>window.__ui.give("launch_engine"));
  const before=await inventory(guest);
  await host.evaluate(()=>window.__coop.leave());
  await wait(guest,()=>window.__coop.debug().state!=="connected");
  assert(await guest.evaluate(()=>window.__G.scene==="raid"&&!!window.__G.save.activeRaid),"guest continues the active raid after disconnecting");
  assert(JSON.stringify(await inventory(guest))===JSON.stringify(before),"disconnect neither loses nor duplicates carried supplies");
  await exit(guest,false);await wait(guest,()=>window.__G.scene==="bunker");
  await exit(host,false);await wait(host,()=>window.__G.scene==="bunker");
  for(const p of pages) {
    const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem("bv_g1")));
    assert(!saved.activeRaid&&saved.settlements.length===2,"both completed raids are saved exactly once");
  }
  assert(errors.length===0,`no runtime errors in either character: ${errors.join(" | ")}`);
  console.log(`PASS ${checks} two-player coordination checks`);
} finally { await browser?.close(); await server.close(); }
