// Summarise tools/perf/profile.mjs output: the top self-time functions of the CPU profile (with garbage collection
// as its own row) and the top allocation sites of the sampling heap profile.
// --callers=name lists who calls `name` (self time charged to the calling function and line).
// --spikes lists the busiest 40 ms windows (the hitch frames) and what ran in each.
//   node tools/perf/profsum.mjs /tmp/bv-perfprof/boss [--top=25] [--callers=getBoundingClientRect] [--spikes]
import { readFile } from "node:fs/promises";

const base = process.argv[2];
const top = Number((process.argv.find((a) => a.startsWith("--top=")) ?? "--top=25").split("=")[1]);
const where = (cf) => `${cf.functionName || "(anon)"} ${cf.url.split("/").pop()}:${cf.lineNumber + 1}`;

const cpu = JSON.parse(await readFile(`${base}.cpuprofile`, "utf8"));
const byId = new Map(cpu.nodes.map((n) => [n.id, n]));
const self = new Map();
const deltas = cpu.timeDeltas;
cpu.samples.forEach((id, i) => {
  const key = where(byId.get(id).callFrame);
  self.set(key, (self.get(key) ?? 0) + (deltas[i] ?? 0) / 1000);
});
const total = [...self.values()].reduce((a, b) => a + b, 0);
const callersOf = (process.argv.find((a) => a.startsWith("--callers=")) ?? "").split("=")[1];
if (callersOf) {
  const parent = new Map();
  for (const n of cpu.nodes) for (const c of n.children ?? []) parent.set(c, n);
  const by = new Map();
  cpu.samples.forEach((id, i) => {
    let n = byId.get(id);
    if (n.callFrame.functionName !== callersOf) return;
    const chain = [];
    for (let k = 0; k < 3 && parent.get(n.id); k++) {
      n = parent.get(n.id);
      chain.push(where(n.callFrame));
    }
    const key = chain.join(" < ");
    by.set(key, (by.get(key) ?? 0) + (deltas[i] ?? 0) / 1000);
  });
  console.log(`Callers of ${callersOf}`);
  for (const [k, ms] of [...by].sort((a, b) => b[1] - a[1]).slice(0, top))
    console.log(`${ms.toFixed(1).padStart(8)} ms  ${k}`);
  console.log("");
}
console.log(`CPU self time (${total.toFixed(0)} ms sampled)`);
for (const [k, ms] of [...self].sort((a, b) => b[1] - a[1]).slice(0, top)) {
  console.log(`${ms.toFixed(1).padStart(8)} ms ${((ms / total) * 100).toFixed(1).padStart(5)}%  ${k}`);
}

if (process.argv.includes("--spikes")) spikes();
function spikes() {
  const WINDOW = 40_000;
  const parent = new Map();
  for (const n of cpu.nodes) for (const c of n.children ?? []) parent.set(c, n);
  const leafOf = (id) => {
    let n = byId.get(id);
    while (n && parent.get(n.id) && !n.callFrame.url) n = parent.get(n.id);
    return n ? where(n.callFrame) : "?";
  };
  const wins = new Map();
  let t = cpu.startTime;
  cpu.samples.forEach((id, i) => {
    t += deltas[i] ?? 0;
    const fn = byId.get(id).callFrame.functionName;
    if (fn === "(idle)") return;
    const w = Math.floor((t - cpu.startTime) / WINDOW);
    const win = wins.get(w) ?? { busy: 0, fns: new Map() };
    const ms = (deltas[i] ?? 0) / 1000;
    win.busy += ms;
    const key = fn === "(program)" || fn === "(garbage collector)" ? fn : leafOf(id);
    win.fns.set(key, (win.fns.get(key) ?? 0) + ms);
    wins.set(w, win);
  });
  console.log("Busiest 40 ms windows");
  for (const [w, win] of [...wins].sort((a, b) => b[1].busy - a[1].busy).slice(0, 8)) {
    const fns = [...win.fns]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k, ms]) => `${k} ${ms.toFixed(1)}`);
    console.log(`  t=${((w * WINDOW) / 1e6).toFixed(2)} s busy ${win.busy.toFixed(1)} ms: ${fns.join(" | ")}`);
  }
  console.log("");
}
const heap = JSON.parse(await readFile(`${base}.heapprofile`, "utf8"));
const sites = new Map();
(function walk(n) {
  const size = n.selfSize ?? 0;
  if (size) sites.set(where(n.callFrame), (sites.get(where(n.callFrame)) ?? 0) + size);
  for (const c of n.children ?? []) walk(c);
})(heap.head);
const bytes = [...sites.values()].reduce((a, b) => a + b, 0);
console.log(`\nAllocation sites (${(bytes / 1e6).toFixed(1)} MB sampled)`);
for (const [k, b] of [...sites].sort((a, b) => b[1] - a[1]).slice(0, top)) {
  console.log(`${(b / 1e3).toFixed(0).padStart(8)} kB  ${k}`);
}
