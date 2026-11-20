import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const output = resolve(process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks");
const read = (name) => JSON.parse(readFileSync(resolve(output, name), "utf8"));
const results = new Map(read("results.json").map((result) => [result.name, result]));
if (existsSync(`${output}/reruns.json`)) {
  for (const result of read("reruns.json")) results.set(result.name, result);
}
const required = [
  "tsc",
  "test-save",
  "test-settlement",
  "test-progression",
  "tutorialtest",
  "storyshots",
  "questtest",
  "uitest",
  "basetest",
  "economytest",
  "plantcheck",
  "textcheck",
  "guidance",
  "nextstepcheck",
];
for (const name of required) {
  if (!results.has(name)) throw new Error(`Cannot report an unrun check: ${name}`);
}
const guidance = read("guidance.json");
const text = read("textcheck.json");
const next = read("nextstep.json");
const originalNext = structuredClone(next);
const superseded = [];
for (const file of process.argv.slice(2)) {
  const rerun = JSON.parse(readFileSync(file, "utf8"));
  const ids = new Set([...rerun.results, ...rerun.failures].map((entry) => entry.id));
  superseded.push({ file, ids: [...ids], failures: next.failures.filter((entry) => ids.has(entry.id)) });
  next.results = [...next.results.filter((entry) => !ids.has(entry.id)), ...rerun.results];
  next.failures = [...next.failures.filter((entry) => !ids.has(entry.id)), ...rerun.failures];
}
const proposals = JSON.parse(readFileSync("tools/textcheck/proposals.json", "utf8"));
const confirmed = text.failures.filter((failure) =>
  ["words", "meta", "graphemes", "action-first", "preservation"].includes(failure.rule),
);
for (const failure of confirmed) {
  if (!proposals[failure.id]) throw new Error(`Missing rewrite proposal for ${failure.id}`);
}
// textcheck.json keeps the unclassified backlog in its own list (tools/textcheck.mjs)
const coverage = text.coverage ?? text.failures.filter((failure) => failure.rule === "coverage");
const render = existsSync(`${output}/text-render.json`) ? read("text-render.json") : null;
const replay = existsSync(`${output}/story-replay.json`) ? read("story-replay.json") : null;
const interaction = existsSync(`${output}/text-interaction.json`) ? read("text-interaction.json") : null;
const groups = (rows) =>
  Object.entries(Object.groupBy(rows, (entry) => entry.rule))
    .map(([rule, entries]) => `${rule}: ${entries.length}`)
    .join("; ");
const escape = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const htmlText = (value) => escape(value).replace(/(.{1,90})\s+/gu, "$1\n");
const table = [...results.values()]
  .map(
    (result) =>
      `| ${result.name} | ${result.status === 0 ? "PASS" : "FAIL / BLOCKED"} | ${result.status ?? result.signal} |`,
  )
  .join("\n");
const copyRows = confirmed
  .map((failure, index) => {
    const proposal = proposals[failure.id];
    return (
      `### ${index + 1}. ${failure.source}\n\n` +
      `- ID: \`${failure.id}\`\n- Rule: ${failure.detail}\n- Current: ${failure.text}\n` +
      `- Proposed: **${proposal.rewrite}**\n- Reason: ${proposal.reason}\n`
    );
  })
  .join("\n");
const source = readFileSync(`${output}/build/game.html`, "utf8");
const asset = source.match(/src="(\/assets\/game-[^\"]+\.js)"/)?.[1];
const buildHash = asset
  ? createHash("sha256")
      .update(readFileSync(`${output}/build${asset}`))
      .digest("hex")
  : null;
const failures = [...results.values()].filter((result) => result.status !== 0);
const failureLogs = Object.fromEntries(
  failures
    .filter((result) => existsSync(result.log))
    .filter((result) => !["guidance", "textcheck", "text-render", "nextstepcheck"].includes(result.name))
    .map((result) => [result.name, readFileSync(result.log, "utf8").slice(-16000)]),
);
const glitch = existsSync(`${output}/glitch/glitch.json`) ? read("glitch/glitch.json") : null;
const why = {
  guidance:
    "Unreachable scene/fare targets, lost pinned plans and incorrect eligible/carry states; " +
    "see every case in JSON.",
  nextstepcheck: "Remaining rendered cue/target failures are listed by fixture and rule in JSON after targeted reruns.",
  "nextstep-targeted":
    "A focused rerun still reports the retained assertions that fail; " + "its results replace matching cases.",
  textcheck:
    "Literal budgets/meta labels, five abbreviation-preservation defects " + "and unreviewed delivery/substitutions.",
  "text-render":
    "This command also runs the static gate. A nonzero exit is not itself a wrapping failure; " + "see counts below.",
  "test-textcheck":
    "13 checker regressions pass; " + "the production paragraph-preservation regression fails on five notes.",
  storyshots: "The courier slip loses exact V.P. punctuation in paginate(); the original assertion remains in place.",
  "bot-matrix":
    "The existing runner rejects bv.localhost without a port: " + "it requires ports 5352–5359 before any campaign.",
  glitchcheck:
    `Existing geometry/combat findings: ${JSON.stringify(glitch?.bySev ?? "see log")}. ` + "No gameplay fix was made.",
};
const causes = failures
  .map((result) => `- **${result.name}:** ${why[result.name] ?? "See the retained failure log."}`)
  .join("\n");
const evidence = {
  date: new Date().toISOString(),
  branch: "astra/ux-checks",
  checkpoint: "e5d70c5",
  master: "7c1baec",
  build: { asset, sha256: buildHash },
  results: [...results.values()],
  guidance,
  next: { ...next, superseded, originalFailureCount: originalNext.failures.length },
  text: { files: text.files, entries: text.entries.length, failures: text.failures, allowed: text.allowed },
  proposals,
  render,
  replay,
  interaction,
  failureLogs,
  glitch,
};
const report = `# UX checks: test-engineer report

17 November 2026. Branch: \`astra/ux-checks\`. Worker checkpoint: \`e5d70c5\`.
Merged master \`7c1baec\` first, in merge commit \`7a2a1d9\`. No production UI or gameplay changes.

**Not merge-ready.** ${failures.length} recorded checks fail or cannot complete their contract.
The tooling reports failures rather than waiving them. No text exceptions are approved.

## Execution

| Check | Result | Exit |
| --- | --- | --- |
${table}

The sequenced runner is \`npm run check:ux\`. Browser suites use
\`DIST=/tmp/bv-astra-ux-checks/build BASE=http://bv.localhost node --import ./tools/routed.mjs tools/<suite>.mjs\`.
Builds, logs and transient render evidence are in \`/tmp/bv-astra-ux-checks\`.
All waits ran in the foreground. No concurrent browser suites or background workers were started.
The committed \`UX_CHECKS_EVIDENCE.json\` retains every reported text and guidance failure,
all next-cue observations, render measurements, replay results, proposals and final exit statuses.
The production entry hash is \`${buildHash}\`.

## What still fails, and why

${causes}

The bot matrix's preflight refusal is a tooling blocker, not evidence that its twelve gameplay gates pass
or fail. The release owner must make that runner support the required routed origin (including its Node-side
build fetch) or authorize its dedicated-port mode. No server was started and no port check was bypassed.
The geometry gate exits zero, but records 17 visible, 131 minor and 6 accepted findings; its combat probe
records no overlaps in 1,470 frames. Exit zero is not a claim that the geometry inventory is empty.
Those findings are outside this copy/testing task and remain with their production owners.

## What the new checks establish

- Pure guidance: ${guidance.checks} assertions over ${guidance.fixtures} state fixtures and
  ${guidance.catalogCases} independently gated catalog cases. ${guidance.failures.length} failures
  (${groups(guidance.failures)}).
- Browser guidance: ${next.results.length}/${next.selected} observations after transition settling and menu closure;
  ${next.failures.length} failures (${groups(next.failures) || "none"}). Tracker/tutorial-card purposes are grouped,
  cross-checked against the single guidance module and actual DOM/world visibility. Primary NPC marks must agree.
- Source text: ${text.entries.length} entries across ${text.files} TS/CSS files;
  ${confirmed.length} confirmed text-rule violations and ${coverage.length} metadata-coverage failures.
  Conditional branches, TypeScript wrappers, static concatenation/join/repeat and text attributes are covered.
  Dynamic expressions with no declared maximum fail coverage rather than being counted as source-code words.
- Rendering: ${render?.measurements.length ?? 0} dialogue page/viewport observations,
  ${render?.failures.length ?? "unavailable"} failures. Measurements use real production dialogue markup,
  fonts and viewport-driven UI scaling at 1280×720, 1600×900 and 1920×1080.
- Story replay: ${replay?.measurements.length ?? 0} active/completed job observations,
  ${replay?.failures.length ?? "unavailable"} failures. Tests compare every authored paragraph, open the
  story with one click, skip and replay, and check that the fixture's progress/rewards do not change.
- Reveal controls: ${interaction?.measurements.length ?? 0} giver-voice cases,
  ${interaction?.failures.length ?? "unavailable"} failures. Tests cover partial reveal completion,
  repeated click/key suppression, deliberate advance, skip and zero-speed instant text.

The source scanner is conservative: metadata coverage includes engine/display candidates awaiting review.
Those ${coverage.length} entries are **not** ${coverage.length} proven bad sentences. Each candidate retains
its ID, location and text in the evidence. The required next action is an accountable classification and,
for variables, supported maximum values. Do not bulk-allow the file to make CI green.

## Failure ownership and test corrections

See \`G8_G13_LOGIC_SPECS.md\` for the implementable fare, stash and transition requirements.
The remaining primary-cue failures include vault targets on the island, island targets at home,
absent givers, unavailable fares and explicit plans that disappear into the story endpoint.
The auto-paid Warden-crate job also needs an extraction cue while its crate is carried.
Keeper counts supplied in a home context must not be treated as a live raid pack.
Two rendered Keeper turn-in states also lack the expected primary NPC mark:
\`keeper_lanterns/1/raid\` and \`keeper_fruit/2/raid\`. Their retained tracker and map observations
remain in the evidence; neither missing mark is waived.

Expectation changes retain the underlying checks:

- Tutorial/story dialogue is paged. The helper reads all authored \`data-text\` pages, not only the current
  partial reveal. It does not delete a required sentence assertion. Separate render/replay checks cover visibility.
- The welcome note now says “That's most of the job.”; the test requires that exact sentence and completion credit.
- Dial's check waits for the visible toast after the tutorial card, rather than reading a hidden old toast.
  An AST regression also requires the tutorial call's explicit radio scheduling argument, not merely “Dial”
  in its text. The pre-existing \`hintOn() || true\` unconditional pass was removed.
- Quest tests require the search instruction and the new “Extract with the road map” carry instruction,
  while retaining the one-time payout and exact 20-banana departure debit.
- Storyshot fixtures are written from a blank route so the prior page's unload cannot overwrite them;
  non-tutorial fixtures explicitly skip tutorial state. The stale local variable in the Hedge assertion was repaired.
- The economy test opens the actual “All blueprints” disclosure before asserting its lock reasons and selecting
  a production line. It does not force-click hidden cards or remove the locked-card checks.
- Completed extraction fixtures now set extraction statistics as well as task credit, then grant arrivals.
  Otherwise a fabricated state could report a missing Fence after a successful extraction.
  Superseded observations and targeted reruns remain in the evidence; they are not silently discarded.
- Browser setup appends fixture stock instead of replacing a live pack. Replacing it could erase a freshly
  paid tutorial reward and produce a false item-conservation failure. NPC marks get a bounded render-settle
  wait, but missing or unrelated marks still fail. The targeted rerun retains these checks.
- Word counts exclude punctuation-only separators and decorative emoji. The initial whitespace counter
  incorrectly treated a slash and a key emoji as words; regression tests now cover both cases.

## Every confirmed text violation and proposed rewrite

These are proposals for the UI/writing owner, not applied copy changes. Slash-separated boss/controls proposals
mean separate appropriately triggered surfaces, not one longer toast. Prototype entrypoints are included;
they have no approved exemption. Counts with \`[value]\` are lower bounds until substitutions are reviewed.
The five preservation defects share the paginator's splitting of initials. Prefer an abbreviation-aware
paginator that preserves the original characters. The proposed intact note pages are another option;
they do not authorize deleting surrounding text, expanding secret initials or changing reveal timing.

${copyRows}

## Contract limits and remaining approvals

This is not a complete sign-off on the original audit. No writer-approved semantic story-beat map or exposure
baseline was supplied. Literal paragraph preservation does not establish preserved jokes, clue timing or
absence of premature twist disclosure. Job replay tests use constructed saves and production renderers,
not a continuous human playthrough or persistence across every replay interaction.

The browser matrix does not prove physical pathfinding or first-time player recognition. Fetch quantities
are exhaustive in the pure suite; the browser runs the task boundaries and recovery/catalog families.
Independent catalog-gate cases are pure checks, not a second exhaustive browser placement matrix.
The corpus covers production-source TS/CSS candidates, not external/localized text or root HTML shells.
Action-first detection is a reviewed verb heuristic, not an NLP or writer-approved action/target annotation.
The maximum-substitution API is tested, but unresolved production substitutions are still coverage failures.

Render checks exercise dialogue pages and the shipped viewport scaling, not every HUD, aria label or expanded
dynamic surface. Mutation/transition events are captured for that render run; they do not prove exact exposure
durations or safety/radio priority across all gameplay suites. Simultaneous pending arrivals, simultaneous
damage/reload/radio/map events, audible voice/mute behavior and all blocked-placement layouts
remain outside this run's proof. None receives a passing claim or an exemption.

Primary implementation references: this repository's audit and handoff, \`CODE_STANDARDS.md\`, the installed
Rolldown \`parseAst\` interface, Playwright's visibility/actionability contracts, and the existing settlement
tests. They drive AST traversal, actual state-based browser checks, exact item identities and idempotence checks.
The renderer uses production functions, not test copies of player-facing markup.

The saved visual summary is \`.lavish/ux-checks/report.html\`. Lavish is unavailable on this machine.
T3 preview rejects local file URLs, and the Playwright MCP expects an absent Chrome installation.
The existing Playwright library with installed Chromium verified the saved file instead: all 11 proposals,
matching/empty/reset filters, no page errors and no horizontal overflow at 390 pixels. A full-page screenshot
was inspected. T3's HTML preview also rendered the saved content at 728 pixels with no console messages.
These checks do not establish a Lavish feedback session.

The home-placement audit fails on four pre-existing entries:
\`~/0f840a8ea5fae3927f1d1022d7b10fcd0e677cde4bf3681a5fa5d4218c333b86.png\`,
\`~/nltk_data\`, \`~/shorts-pilot\` and \`~/tiny-apps\`. Their creation dates precede this task.
They were not moved or deleted. Task outputs stay in the worktree and the named temporary directory.
`;
const rows = [...results.values()]
  .map(
    (result) =>
      `<tr><td>${escape(result.name)}</td><td>` +
      `${result.status === 0 ? "PASS" : "FAIL / BLOCKED"}</td><td>${result.seconds ?? "—"}s</td></tr>`,
  )
  .join("\n");
const passed = results.size - failures.length;
const percentage = (passed / results.size) * 100;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Bananaville UX checks</title>
<style>
:root{font-family:var(--font-sans,system-ui);color:var(--foreground,#eee);--radius:12px;color-scheme:dark}
body{margin:0}h1{font-size:1.6rem;margin:0 0 8px}h2{font-size:1.15rem}p{line-height:1.5}
.box{padding:16px;background:var(--card,#24242a);border-radius:var(--radius);margin:16px 0}
.muted{color:var(--muted-foreground,#aaa)}table{width:100%;border-collapse:collapse}
td,th{text-align:left;padding:7px 4px;border-bottom:1px solid var(--border,#555)}
.bar{height:24px;background:var(--destructive,#a44242);border-radius:6px;overflow:hidden}
.pass{height:24px;background:var(--success,#419c70);width:${percentage}%}
input{box-sizing:border-box;width:100%;padding:10px;background:var(--secondary,#333);
color:var(--foreground,#eee);border:1px solid var(--border,#777);border-radius:6px}
li{margin:12px 0;line-height:1.5}code{overflow-wrap:anywhere;font-family:var(--font-mono,monospace)}
</style></head><body>
<p class="muted">17 November 2026 · astra/ux-checks · test/tooling only</p>
<div class="box"><h2>Recorded check results</h2><div class="bar" role="img"
aria-label="${passed} checks passed; ${failures.length} failed or blocked"><div class="pass"></div></div>
<p>${passed} passed · ${failures.length} failed or blocked. Individual findings are in the committed evidence.</p>
<table><thead><tr><th>Check</th><th>Result</th><th>Time</th></tr></thead><tbody>
${rows}</tbody></table></div>
<div class="box"><h2>Owner actions</h2><p>Resolve fare and material shortages through reachable routes.
Keep pinned plans through the endpoint. Preserve exact item ownership and one-time transaction payment.
Use G8_G13_LOGIC_SPECS.md for the decision rules and acceptance cases.</p>
<p>${guidance.failures.length} pure guidance failures; ${next.failures.length} browser findings.
${coverage.length} unreviewed text candidates are coverage gaps, not proven bad copy.</p></div>
<h2>Text violations: proposed, not applied</h2><input id="filter" aria-label="Filter text violations"
placeholder="Filter by source or text"><ol id="findings">
${confirmed
  .map(
    (failure) =>
      `<li><code>${escape(failure.source)}</code><br>\n` +
      `${htmlText(failure.text)}<br><strong>\n${htmlText(proposals[failure.id].rewrite)}</strong><br>\n` +
      `${htmlText(proposals[failure.id].reason)}</li>`,
  )
  .join("\n")}</ol>
<p class="muted">Limits: no semantic writer sign-off, all-surface exposure baseline or physical pathfinding proof.
Lavish is unavailable. See the Markdown report for test-harness corrections and remaining coverage.</p>
<script>
document.getElementById('filter').addEventListener('input', function() {
  for (const row of document.querySelectorAll('#findings li')) {
    row.hidden = !row.textContent.toLowerCase().includes(this.value.toLowerCase());
  }
});
</script></body></html>`;

function patch(path, contents) {
  if (existsSync(path)) {
    const old = readFileSync(path, "utf8");
    return (
      `*** Update File: ${path}\n@@\n${old
        .trimEnd()
        .split("\n")
        .map((line) => `-${line}`)
        .join("\n")}\n` +
      `${contents
        .trimEnd()
        .split("\n")
        .map((line) => `+${line}`)
        .join("\n")}\n`
    );
  }
  return `*** Add File: ${path}\n${contents
    .trimEnd()
    .split("\n")
    .map((line) => `+${line}`)
    .join("\n")}\n`;
}
process.stdout.write(
  "*** Begin Patch\n" +
    patch("research/ux/UX_CHECKS_REPORT.md", report) +
    patch("research/ux/UX_CHECKS_EVIDENCE.json", JSON.stringify(evidence, null, 2)) +
    patch(".lavish/ux-checks/report.html", html) +
    "*** End Patch\n",
);
