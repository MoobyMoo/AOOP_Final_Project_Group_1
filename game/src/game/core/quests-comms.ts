import type { QuestDef } from "./quest-types";

export const COMMS_QUESTS: QuestDef[] = [{
  id: "comms_parts", giver: "radio", main: true, turnIn: "home",
  title: "Recover the Transmitter Components", requires: ["radio_static"],
  brief: "Recover the tower's antenna coil, the barn's regulator and the ferry's receiver. Extract and deliver to Dial.",
  offer: ["Three failures. Three spare parts. Three places the island would rather you didn't visit."],
  progress: "Tower sack, barn parts bins, ferry locker. Bring the components back intact.",
  done: ["Antenna, power, receiver. Installed and bolted down. Now we can tune the transmitter."],
  deliver: "the transmitter components",
  tasks: [
    { t: "fetch", item: "comms_antenna", n: 1, text: "Recover the Antenna Coil", noun: "the antenna coil", where: "the watchtower sack", at: "tower-sack" },
    { t: "fetch", item: "comms_regulator", n: 1, text: "Recover the Power Regulator", noun: "the power regulator", where: "the plantation barn's parts bins", at: "barn-parts" },
    { t: "fetch", item: "comms_receiver", n: 1, text: "Recover the Marine Receiver", noun: "the marine receiver", where: "the prison ferry's locker", at: "ferry-locker" },
  ],
  rewards: [{ t: "unlock", key: "story:radio-components", text: "Transmitter components installed" }],
}, {
  id: "comms_restore", giver: "radio", main: true, turnIn: "home",
  title: "Restore the Island Radio", requires: ["comms_parts"],
  brief: "Read the watchtower service log, then match the carrier, bandwidth and polarity at the vault console.",
  offer: ["The old transmitter still has a voice. Help me find its frequency."],
  progress: "Open Communications in the vault and tune the transmitter.",
  done: ["We have a reply. There is a repairable launch at the smugglers' anchorage.",
    "A working engine, fuel and navigation. That's our way off this island."],
  tasks: [
    { t: "note", note: "note_radio_service", text: "Read the tower service log", where: "the watchtower sack", at: "tower-sack" },
    { t: "act", act: "comms_tune", n: 1, text: "Tune the vault transmitter" },
  ],
  rewards: [
    { t: "unlock", key: "story:communications", text: "Communications restored" },
    { t: "unlock", key: "dest:anchorage", text: "Smuggler's Anchorage survey route" },
  ],
}];
