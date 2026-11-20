export const words = (text) =>
  text
    .trim()
    .split(/\s+/u)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
export const META = /\b(?:next\s*:|next step|objective\s*:|what do I do next)\b|\b(?:next|objective)\s*:/iu;
const VERBS = [
  "open",
  "take",
  "read",
  "reload",
  "bonk",
  "stand",
  "walk",
  "run",
  "dash",
  "ride",
  "sell",
  "build",
  "find",
  "search",
  "extract",
  "give",
  "report",
  "hear",
  "raid",
  "loot",
  "get",
  "collect",
  "bring",
  "talk",
  "use",
  "press",
  "reach",
  "win",
  "follow",
  "inspect",
  "visit",
  "buy",
  "place",
  "clear",
  "pick",
  "keep",
  "check",
  "return",
  "meet",
  "head",
  "go",
  "hold",
  "sprint",
  "drink",
  "eat",
  "equip",
  "put",
  "send",
  "listen",
  "survive",
  "knock",
  "say",
  "come",
  "set",
];
export const ACTION = new RegExp(`^(?:${VERBS.join("|")})\\b`, "iu");
const LIMITS = { task: 8, dialogue: 20, toast: 14, radio: 14, bark: 12, note: 59, required: 20 };
export const FIX_CLASS = {
  coverage: "Declare delivery, optionality and longest supported substitutions; review non-player candidates",
  words: "Shorten or split into player-paced beats without dropping mechanics or story facts",
  meta: "Replace the meta label with its concrete action and target",
  "action-first": "Review the action/target; move the action ahead of the first clause",
  graphemes: "Split at a writer-approved beat boundary",
  preservation: "Restore every authored paragraph in its original order",
  render: "Reflow the actual panel without clipping text or hiding controls",
  "ui-budget": "Cut it: buttons 3 words, labels 4, hints 10, cell labels 2 words and 11 characters (no font shrink)",
};

export function checkEntry(entry) {
  const issues = [];
  const add = (rule, detail) => issues.push({ id: entry.id, source: entry.source, text: entry.text, rule, detail });
  const required = ["audience", "kind", "delivery", "trigger", "speaker", "optional", "substitutions"];
  const missing = required.filter((key) => entry[key] === null || entry[key] === undefined);
  if (missing.length || entry.delivery === "unknown" || Object.values(entry.substitutions ?? {}).includes(null)) {
    add("coverage", `Unreviewed delivery or maximum substitution: ${missing.join(", ") || entry.delivery}`);
  }
  if (META.test(entry.text)) add("meta", "Replace the meta label with the concrete action and target");
  const limit = LIMITS[entry.kind] ?? (entry.delivery === "required" ? 20 : null);
  let expanded = entry.text;
  for (const [placeholder, maximum] of Object.entries(entry.substitutions ?? {})) {
    if (typeof maximum === "string") expanded = expanded.replaceAll(`{${placeholder}}`, maximum);
  }
  const count = words(expanded);
  if (limit !== null && count > limit) add("words", `${count} words; maximum ${limit}`);
  if (entry.kind === "task" && !ACTION.test(entry.text)) add("action-first", "Start with the reviewed action verb");
  if (entry.kind === "truncation") add("preservation", "Review the dialogue slice; no paragraph may disappear");
  if (entry.kind === "dialogue") {
    const count = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(expanded)].length;
    if (count > 120) add("graphemes", `${count} graphemes; maximum 120`);
  }
  return issues;
}

export function validateAllowlist(entries, today = new Date().toISOString().slice(0, 10)) {
  const seen = new Set();
  for (const entry of entries) {
    for (const field of ["id", "rule", "reason", "owner", "approver", "expiry"]) {
      if (typeof entry[field] !== "string" || !entry[field].trim()) throw new Error(`Exception needs ${field}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(entry.expiry) || entry.expiry < today) {
      throw new Error(`Exception expired or invalid: ${entry.id}`);
    }
    const key = `${entry.id}:${entry.rule}`;
    if (seen.has(key)) throw new Error(`Duplicate exception: ${key}`);
    seen.add(key);
  }
  return entries;
}
