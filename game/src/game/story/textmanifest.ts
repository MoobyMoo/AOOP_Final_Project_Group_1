import { QUESTS, TUTORIAL_RECOVERY } from "../core/quest-data";
import { ARRIVALS } from "../core/arrivals";
import { CATALOG } from "../home/catalog";
import { NOTES, BARNEY_LEDGER } from "../loot/storyitems";
import { INVESTOR_HEADLINE, RADIO_TOASTS, SAL_COUNTS } from "./npcs";
import { BARKS, CHATTER, GREET, RESPONSES } from "./npc-lines";
import { paginate } from "./typewriter";

export type TextEntry = {
  id: string;
  source: string;
  text: string;
  audience: "player";
  kind: string;
  delivery: string;
  trigger: string;
  speaker: string;
  optional: boolean;
  substitutions: Record<string, string>;
};

export { paginate } from "./typewriter";

export function textCorpus() {
  const entries: TextEntry[] = [];
  const blocks: { id: string; lines: readonly string[] }[] = [];
  function add(id: string, source: string, text: string, kind: string, speaker: string, optional = false) {
    entries.push({
      id,
      source,
      text,
      kind,
      speaker,
      optional,
      audience: "player",
      trigger: id,
      delivery: kind === "dialogue" ? "paged" : optional ? "on-demand" : "required",
      substitutions: {},
    });
  }
  function pages(id: string, source: string, lines: readonly string[], speaker: string) {
    blocks.push({ id, lines });
    paginate(lines).forEach((text, index) => add(`${id}/page/${index}`, source, text, "dialogue", speaker));
  }
  const questSource = "src/game/core/quest-data.ts";
  for (const quest of QUESTS) {
    add(`quest/${quest.id}/title`, questSource, quest.title, "text", "system", true);
    add(`quest/${quest.id}/brief`, questSource, quest.brief, "text", quest.giver, true);
    pages(`quest/${quest.id}/progress`, questSource, [quest.progress], quest.giver);
    quest.tasks.forEach((task, index) => {
      add(`quest/${quest.id}/task/${index}`, questSource, task.text, "task", "system");
    });
    for (const phase of ["offer", "almost", "done"] as const) {
      pages(`quest/${quest.id}/${phase}`, questSource, quest[phase] ?? [], quest.giver);
    }
    if (quest.hint) add(`quest/${quest.id}/hint`, questSource, quest.hint, "radio", "Dial");
  }
  pages("tutorial/recovery", questSource, TUTORIAL_RECOVERY, "Barney");
  const npcSource = "src/game/story/npcs.ts";
  for (const [speaker, lines] of Object.entries(BARKS)) {
    for (const line of lines) add(`bark/${line.id}`, npcSource, line.text, "bark", speaker);
  }
  for (const [speaker, lines] of Object.entries(GREET)) {
    lines.forEach((line, index) => pages(`greet/${speaker}/${index}`, npcSource, [line.text], speaker));
  }
  CHATTER.forEach((line, index) => {
    pages(`chatter/${index}`, npcSource, Array.isArray(line) ? line : [line], "Dial");
  });
  RADIO_TOASTS.forEach((text, index) => add(`radio/${index}`, npcSource, text, "radio", "Dial"));
  pages("investor", npcSource, [INVESTOR_HEADLINE], "Dial");
  pages("sal-counts", npcSource, [SAL_COUNTS], "Sal");
  for (const response of RESPONSES) {
    pages(`response/${response.id}`, npcSource, response.reply, response.npc);
    add(`response/${response.id}/you`, npcSource, response.you, "dialogue", "player", true);
  }
  for (const arrival of ARRIVALS) {
    add(`arrival/${arrival.id}`, "src/game/core/arrivals.ts", arrival.line, "required", arrival.id);
  }
  for (const note of NOTES) {
    add(`note/${note.id}`, "src/game/loot/storyitems.ts", note.text, "note", "note", true);
    blocks.push({ id: `note/${note.id}`, lines: [note.text] });
  }
  BARNEY_LEDGER.forEach((note, index) => {
    add(`ledger/${index}`, "src/game/loot/storyitems.ts", note.text, "note", "Barney", true);
  });
  for (const facility of CATALOG) {
    add(`facility/${facility.id}`, "src/game/home/catalog.ts", facility.does, "text", "system", true);
    facility.levels?.forEach((level, index) => {
      add(`facility/${facility.id}/level/${index}`, "src/game/home/catalog.ts", level.does, "text", "system", true);
    });
  }
  return { entries, blocks };
}

export const textManifest = () => textCorpus().entries;
