import assert from "node:assert/strict";
import { test } from "node:test";
import { checkEntry, validateAllowlist, words } from "./textcheck/rules.mjs";
import { scanSource } from "./textcheck/source.mjs";
import { loadModule } from "./ux-bundle.mjs";
import { readFile } from "node:fs/promises";

const entry = (text, kind = "task") => ({
  id: "fixture",
  source: "fixture.ts:1",
  text,
  kind,
  audience: "player",
  delivery: "required",
  trigger: "fixture",
  speaker: "system",
  optional: false,
  substitutions: {},
});

test("task budgets and action-first instructions", () => {
  assert.deepEqual(checkEntry(entry("Open Barney's crate")), []);
  assert.ok(checkEntry(entry("The crate, open it")).some((item) => item.rule === "action-first"));
  assert.ok(checkEntry(entry("Find one two three four five six seven eight")).some((item) => item.rule === "words"));
});

test("word budgets exclude punctuation separators and decorative emoji", () => {
  assert.equal(words("🗝️ Use the key · Open [E]"), 5);
  assert.equal(words("Switch guns (1 / 2)"), 4);
});

test("short strings, meta labels, assembled blocks and missing metadata fail", () => {
  assert.ok(checkEntry(entry("Next: Open crate")).some((item) => item.rule === "meta"));
  assert.ok(checkEntry(entry("word ".repeat(15), "toast")).some((item) => item.rule === "words"));
  assert.ok(checkEntry({ ...entry("Open crate"), delivery: null }).some((item) => item.rule === "coverage"));
  const scanned = scanSource("fixture.ts", 'hud.toast("one two three four five six seven " + "eight ".repeat(8));');
  assert.ok(scanned.some((item) => item.kind === "toast"));
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "coverage"));
});

test("AST handles templates, attributes and excludes import specifiers", () => {
  const scanned = scanSource(
    "fixture.ts",
    'import x from "./Next: engine";\n' +
      "hud.toast(`Found ${count} things`);\n" +
      'view.innerHTML = `<button title="Next step">Go</button>`;',
  );
  assert.ok(scanned.some((item) => item.text.includes("Next step")));
  assert.ok(scanned.some((item) => item.kind === "toast" && Object.keys(item.substitutions).length));
  assert.ok(!scanned.some((item) => item.text.includes("engine")));
});

test("radio classification follows the scheduling argument, not the speaker label", async () => {
  const scanned = scanSource("fixture.ts", 'hud.toast("Dial: a hazard"); hud.toast("Dial: a story", "radio");');
  assert.equal(scanned.find((item) => item.text === "Dial: a hazard").kind, "toast");
  assert.equal(scanned.find((item) => item.text === "Dial: a story").kind, "radio");
  const path = "src/game/story/tutorial.ts";
  const tutorial = scanSource(path, await readFile(path, "utf8"));
  assert.equal(tutorial.filter((item) => item.kind === "radio" && item.text.includes("Dial:")).length, 1);
});

test("exceptions need accountable, unexpired reasons and exact identities", () => {
  assert.throws(() => validateAllowlist([{ id: "fixture", rule: "words" }]), /reason/);
  assert.throws(
    () =>
      validateAllowlist([
        {
          id: "fixture",
          rule: "words",
          reason: "reviewed",
          owner: "writer",
          approver: "owner",
          expiry: "2000-01-01",
        },
      ]),
    /expired/,
  );
  assert.deepEqual(validateAllowlist([]), []);
});

test("dynamic expression source is not counted as visible words", () => {
  const scanned = scanSource("fixture.ts", 'hud.toast(ok ? "Take it" : "Leave it");');
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "coverage"));
  assert.ok(!scanned.flatMap(checkEntry).some((item) => item.rule === "words"));
});

test("declared maximum substitutions count toward the surface budget", () => {
  const expanded = { ...entry("Take {item}", "toast"), substitutions: { item: "word ".repeat(14).trim() } };
  assert.ok(checkEntry(expanded).some((item) => item.rule === "words"));
  const repeated = { ...entry("{item} {item}", "toast"), substitutions: { item: "word ".repeat(8).trim() } };
  assert.ok(checkEntry(repeated).some((item) => item.rule === "words"));
});

test("static arrays and repeated fragments are counted as one display block", () => {
  const scanned = scanSource(
    "fixture.ts",
    'hud.toast(["one two three four five six seven eight", ' +
      '"nine ten eleven twelve thirteen fourteen fifteen"].join(" "));',
  );
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "words"));
  const repeated = scanSource("fixture.ts", 'hud.toast("word ".repeat(15));');
  assert.ok(repeated.flatMap(checkEntry).some((item) => item.rule === "words"));
});

test("short forbidden labels and silent dialogue slicing are caught", () => {
  const scanned = scanSource("fixture.ts", 'const label = "Next:"; const shown = lines.slice(0, 1);');
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "meta"));
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "preservation"));
});

test("TypeScript value wrappers do not hide player text", () => {
  const scanned = scanSource(
    "fixture.ts",
    'const labels = ["Next:"] as const;' + 'hud.toast(("word ".repeat(15)) satisfies string);',
  );
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "meta"));
  assert.ok(scanned.some((item) => item.kind === "toast"));
});

test("conditional sink branches retain their text budgets", () => {
  const long = "word ".repeat(15).trim();
  const scanned = scanSource("fixture.ts", `hud.toast(ok ? "${long}" : "Take it");`);
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "words"));
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "coverage"));
});

test("speak reads its text argument and attributes distinguish labels from classes", () => {
  const long = "word ".repeat(13).trim();
  const scanned = scanSource(
    "fixture.ts",
    `speak("barney", "${long}");` +
      'view.setAttribute("class", "Next:"); view.setAttribute("aria-label", "Next step");',
  );
  assert.ok(scanned.some((item) => item.kind === "bark" && item.text === long));
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "words"));
  assert.equal(scanned.filter((item) => item.text === "Next:").length, 0);
  assert.ok(scanned.flatMap(checkEntry).some((item) => item.rule === "meta"));
});

test("pagination preserves every authored paragraph in order", async () => {
  const { textCorpus, paginate } = await loadModule("src/game/story/textmanifest.ts", "textmanifest-selftest");
  const changed = [];
  for (const block of textCorpus().blocks) {
    const original = block.lines.join(" ").replace(/\s+/gu, " ").trim();
    const displayed = paginate(block.lines).join(" ").replace(/\s+/gu, " ").trim();
    if (displayed !== original) changed.push({ id: block.id, original, displayed });
  }
  assert.deepEqual(changed, [], "Pagination must preserve authored text, including initials and abbreviations");
});

test("UI v6 chrome budgets: buttons 3 words, labels 4, hints 10, cell labels 2 words", async () => {
  const { checkChrome } = await import("./textcheck/chrome.mjs");
  const over = checkChrome(
    "src/game/ui/loot-card.ts",
    'x = `<button class="v6-btn">Take every single item</button>`;\n' +
      'say("This sentence explains far too much about what the layout already shows");\n  row("A long row label here", 1);',
  );
  assert.deepEqual(
    over.map((issue) => issue.detail.split(" ")[0]),
    ["button", "label", "hint"],
  );
  const fine = checkChrome(
    "src/game/ui/loot-card.ts",
    'x = `<button class="v6-btn">Take all</button>`; say("Pack full"); row("Worth", 1);',
  );
  assert.equal(fine.length, 0);
  assert.equal(checkChrome("src/game/loot/shortnames.ts", '  banana: "Banana Bunch Big",').length, 1);
});
