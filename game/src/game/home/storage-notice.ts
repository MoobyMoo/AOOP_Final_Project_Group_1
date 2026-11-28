// Builds a load put back in storage (home/facilities.ts sanitizeBase records them in base.moved): said once when you
// arrive in the vault, and kept in the Notes log (story/joblog.ts). Moo's lead, 2026-11-28: no silent loss when a
// cell becomes someone's spot (Dial's deeper alcove, Barney's two spots, the pod's door).
import type { SaveV1 } from "../contracts";
import { defOf } from "./facilities-place";
import { head } from "./plate";

type Moved = NonNullable<SaveV1["base"]["moved"]>[number];
/** who needed the cell, from the placement reason ("Reserved for <name>"), in a line the player reads */
const WHO: [RegExp, string][] = [
  [/Uncle Barney/, "Barney needed his spot back."],
  [/Banana Express/, "The Banana Express needs its door clear."],
  [/radio desk/, "Dial needed room for his desk."],
  [/Fence/, "The Fence needed his window clear."],
  [/Sal/, "Sal needed his desk clear."],
];
/** the opening of a moved build's line: whose spot it was, or that it no longer fit */
export function movedWhy(m: Moved) {
  for (const [re, line] of WHO) if (re.test(m.why)) return line;
  return "It no longer fit where it stood.";
}
/** one moved build, as the notice and the Notes log say it */
export const movedLine = (m: Moved) => `${movedWhy(m)} Your ${defOf(m.def)?.name ?? m.def} is in storage.`;
/** the notice's panel for the builds not yet told, or "" (and marks them told; the caller saves) */
export function takeStorageNotice(save: SaveV1) {
  const fresh = (save.base.moved ?? []).filter((m) => !m.seen);
  if (!fresh.length) return "";
  for (const m of fresh) m.seen = true;
  const rows = fresh.map((m) => `<p>${movedLine(m)}</p>`).join("");
  return `${head("Moved to storage", "Place it again from Blueprints")}${rows}`;
}
