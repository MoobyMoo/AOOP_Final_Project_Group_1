import type { QuestDef } from "./quest-types";

export const ESCAPE_QUESTS: QuestDef[] = [{
  id: "escape_survey", giver: "radio", main: true, turnIn: "home", requires: ["comms_restore"],
  title: "Survey the Escape Launch",
  brief: "Take the anchorage route, survey the landing and extract. Report to Dial at the vault.",
  offer: ["A launch is waiting at the anchorage. Find out what still works, then come home."],
  progress: "Deploy to Smuggler's Anchorage and return by any open exit.",
  done: ["Hull's sound. Engine's missing. Fuel tank's empty. Navigation's a polite guess.", "We can fix all three."],
  tasks: [{ t: "extract", dest: "anchorage", n: 1, text: "Return from Smuggler's Anchorage" }],
  rewards: [{ t: "unlock", key: "story:escape-hull", text: "Escape launch repair plan" }],
}];
