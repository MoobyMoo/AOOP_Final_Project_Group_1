// Dev-only A* and nav replan profiler (active only with ?prof; zero cost otherwise).
// Tracks per-sim-step A* calls, visited nodes, elapsed ms and enemy-nav fallback branches on window.__navProf.
export const NAV_PROF = typeof location !== "undefined" && new URLSearchParams(location.search).has("prof");

type NavStepStats = {
  t: number;
  calls: number;
  nodes: number;
  ms: number;
  blockedGoal: number;
  failed: number;
  capped: number;
  replans: number;
  straight: number;
  farReplans: number;
  pocketEntries: number;
  pocketCalls: number;
  doorEntries: number;
  doorCalls: number;
};

const empty = (): NavStepStats => ({
  t: 0,
  calls: 0,
  nodes: 0,
  ms: 0,
  blockedGoal: 0,
  failed: 0,
  capped: 0,
  replans: 0,
  straight: 0,
  farReplans: 0,
  pocketEntries: 0,
  pocketCalls: 0,
  doorEntries: 0,
  doorCalls: 0,
});

let cur = empty();
const totals = empty();
const steps: NavStepStats[] = [];
let simSteps = 0;

const navProf = {
  steps,
  totals,
  get simSteps() {
    return simSteps;
  },
};

if (NAV_PROF && typeof window !== "undefined") {
  (window as unknown as { __navProf: unknown }).__navProf = navProf;
}

export function navProfReset() {
  if (!NAV_PROF) return;
  cur = empty();
  Object.assign(totals, empty());
  steps.length = 0;
  simSteps = 0;
}

export function navProfPath(nodes: number, ms: number, blockedGoal: boolean, failed: boolean, capped: boolean) {
  cur.calls++;
  cur.nodes += nodes;
  cur.ms += ms;
  if (blockedGoal) cur.blockedGoal++;
  if (failed) cur.failed++;
  if (capped) cur.capped++;
}

export function navProfReplan(
  far: boolean,
  straight: boolean,
  pocketEntry: boolean,
  pocketCalls: number,
  doorEntry: boolean,
  doorCalls: number,
) {
  cur.replans++;
  if (far) cur.farReplans++;
  if (straight) cur.straight++;
  if (pocketEntry) cur.pocketEntries++;
  cur.pocketCalls += pocketCalls;
  if (doorEntry) cur.doorEntries++;
  cur.doorCalls += doorCalls;
}

export function navProfStep(raidT: number) {
  if (!NAV_PROF) return;
  simSteps++;
  if (cur.calls === 0 && cur.replans === 0) return;
  cur.t = +raidT.toFixed(3);
  cur.ms = +cur.ms.toFixed(3);
  totals.calls += cur.calls;
  totals.nodes += cur.nodes;
  totals.ms = +(totals.ms + cur.ms).toFixed(3);
  totals.blockedGoal += cur.blockedGoal;
  totals.failed += cur.failed;
  totals.capped += cur.capped;
  totals.replans += cur.replans;
  totals.straight += cur.straight;
  totals.farReplans += cur.farReplans;
  totals.pocketEntries += cur.pocketEntries;
  totals.pocketCalls += cur.pocketCalls;
  totals.doorEntries += cur.doorEntries;
  totals.doorCalls += cur.doorCalls;
  steps.push(cur);
  cur = empty();
}
