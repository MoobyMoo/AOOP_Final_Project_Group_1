import type { QuestDef } from "./quest-types";

export const COMMS_QUESTS: QuestDef[] = [{
  id: "comms_restore", giver: "radio", main: true, turnIn: "home",
  title: "Restore the Island Radio", requires: ["radio_static"],
  brief: "Return to the vault and tune Dial's repaired radio.",
  offer: ["The old transmitter still has a voice. Help me find its frequency."],
  progress: "Open Communications in the vault and tune the transmitter.",
  done: ["We have a reply. There is a repairable launch at the smugglers' anchorage.",
    "A working engine, fuel and navigation. That's our way off this island."],
  tasks: [{ t: "act", act: "comms_tune", n: 1, text: "Tune the vault transmitter" }],
  rewards: [{ t: "unlock", key: "story:communications", text: "Communications restored" }],
}];
