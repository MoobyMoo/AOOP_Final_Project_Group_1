// UI v6 phase 2 and 3 text budgets for the chrome of the screens they own (the owner, 2026-11-20: "a lot of parts
// are still way too verbose"; Duckov's screens say very little). Static, over the source of those screens: buttons at
// most 3 words, labels at most 4, one-line hints at most 10, an item's short cell label at most 2 words and 11
// characters.
// Story content (quest data, dialogue lines, notes, item names and blurbs) is not chrome and is checked elsewhere.
import { words } from "./rules.mjs";

export const CHROME_FILES = [
  "src/game/ui/lootview.ts",
  "src/game/ui/loot-html.ts",
  "src/game/ui/loot-card.ts",
  "src/game/ui/loot-actions.ts",
  "src/game/ui/menubar.ts",
  "src/game/ui/payout.ts",
  "src/game/ui/itemcopy.ts",
  "src/game/ui/equipui.ts",
  "src/game/story/joblog.ts",
  "src/game/story/dialogue.ts",
  "src/game/loot/shortnames.ts",
  // UI v6 phase 3: the vault's chrome and plates, build mode, the creator
  "src/game/home/vault-panel.ts",
  "src/game/home/station-fence.ts",
  "src/game/home/build-hud.ts",
  "src/game/ui/creator.ts",
  "src/game/ui/creator-html.ts",
];
export const BUDGET = { button: 3, label: 4, hint: 10 };
/** the patterns that hold chrome text in those files, by budget. Each captures the text in group 1 */
const PATTERNS = [
  // a button's own words: <button ...>words</button>, the card's act("primary", "Take"), a pill's text
  ["button", /<button\b[^>]*>((?:[^<$]|\$\{[^}]*\})*?)<\/button>/gu],
  ["button", /\bact\("[a-z]+",\s*"([^"]+)"/gu],
  ["button", /\bprim\s*=\s*[^;]*?"([^"]+)"/gu],
  // labels: header strips, slot names, card rows, kind tags, the slip's titles, the side card's strips
  ["label", /class="v6-strip[^"]*">([^<$]+)/gu],
  ["label", /class="lab">([^<$]+)</gu],
  ["label", /\{ src: "[^"]+", label: "([^"]+)" \}/gu],
  ["label", /\brow\("([^"]+)"/gu],
  ["label", /out\.push\(\["([^"]+)"/gu],
  ["label", /\btag = (?:[^;]*?)"([^"]+)"/gu],
  ["label", /^\s+(?:locked|available|active|ready|done|sea|bonked|raft|tunnel|boat|hatch): "([^"]+)"/gmu],
  // one-line hints: the screen's messages, empty states and the slip's notes
  ["hint", /\bsay\("([^"]+)"/gu],
  ["hint", /class="(?:jdim|none)">([^<$]+)/gu],
  ["hint", /`([^`$\n]{1,200}?(?:satchel|delivery|bonus)[^`$\n]{0,200}?)`/gu],
];
const clean = (s) =>
  s
    .replace(/\$\{[^}]*\}/gu, " ")
    .replace(/<[^>]*>/gu, " ")
    .replace(/&[a-z]+;/gu, " ")
    .trim();

/** every chrome string over its budget in one file's source */
export function checkChrome(path, text) {
  const issues = [];
  const line = (index) => text.slice(0, index).split("\n").length;
  for (const [kind, re] of PATTERNS) {
    for (const m of text.matchAll(re)) {
      const t = clean(m[1]);
      if (!t || !/[\p{L}]/u.test(t)) continue;
      const n = words(t);
      if (n > BUDGET[kind]) {
        issues.push({
          id: `${path}:${line(m.index)}:${kind}`,
          source: `${path}:${line(m.index)}`,
          text: t,
          rule: "ui-budget",
          detail: `${kind} has ${n} words; at most ${BUDGET[kind]}`,
        });
      }
    }
  }
  if (path.endsWith("shortnames.ts")) {
    for (const m of text.matchAll(/\b[a-z0-9_]+: "([^"]+)"/gu)) {
      if (words(m[1]) > 2 || m[1].length > 11) {
        issues.push({
          id: `${path}:${line(m.index)}:short`,
          source: `${path}:${line(m.index)}`,
          text: m[1],
          rule: "ui-budget",
          detail: "a cell label: at most 2 words and 11 characters",
        });
      }
    }
  }
  return issues;
}
