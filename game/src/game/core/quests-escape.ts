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
}, {
  id: "escape_engine", giver: "radio", main: true, turnIn: "home", requires: ["escape_survey"],
  title: "Recover the Marine Engine", brief: "Defeat Foreman Knucklebark, recover the engine from his body, then extract and deliver it to Dial.",
  offer: ["The foreman collected engines. We only need one."], progress: "Find the marine engine and get it home.",
  done: ["Engine installed. That part stays fixed, even if the next trip goes badly."], deliver: "the marine engine",
  tasks: [
    { t: "ko", kind: "boss", n: 1, text: "Defeat Foreman Knucklebark", where: "the loading yard", at: "ring:plantation-boss" },
    { t: "fetch", item: "launch_engine", n: 1, text: "Recover the Marine Engine", noun: "the marine engine", where: "the defeated foreman's body", at: "ring:plantation-boss" },
  ],
  rewards: [{ t: "unlock", key: "story:launch-engine", text: "Marine engine installed" }],
}, {
  id: "escape_fuel", giver: "radio", main: true, turnIn: "home", requires: ["escape_survey"],
  title: "Secure the Escape Fuel", brief: "Recover a sealed fuel tank from the ferry's engine stores. Extract and deliver it to Dial.",
  offer: ["Fuel that hasn't spent a decade in seawater. That's the difficult bit."], progress: "Search the stores beside the ferry's stern.",
  done: ["Fuel tank installed and sealed. No leaking bananas, no leaking petrol."], deliver: "the sealed fuel tank",
  tasks: [{ t: "fetch", item: "launch_fuel", n: 1, text: "Recover a Sealed Fuel Tank", noun: "the sealed fuel tank", where: "the ferry's engine stores", at: "ferry-engine" }],
  rewards: [{ t: "unlock", key: "story:launch-fuel", text: "Sealed fuel tank installed" }],
}, {
  id: "escape_navigation", giver: "radio", main: true, turnIn: "home", requires: ["escape_survey"],
  title: "Recover the Navigation Unit", brief: "Defeat two Hired Guns and recover the watchtower navigation unit. Extract and deliver it to Dial.",
  offer: ["The sea has no signposts. Bring me something that knows north."], progress: "The watchtower guards kept a navigation unit in their sack.",
  done: ["Navigation installed. We can finally leave in a direction that means something."], deliver: "the navigation unit",
  tasks: [
    { t: "ko", kind: "hired", n: 2, text: "Defeat two Hired Guns", where: "the plantation guard posts", at: "ring:plantation" },
    { t: "fetch", item: "launch_navigation", n: 1, text: "Recover the Navigation Unit", noun: "the navigation unit", where: "the watchtower sack", at: "tower-sack" },
  ],
  rewards: [{ t: "unlock", key: "story:launch-navigation", text: "Navigation unit installed" }],
}, {
  id: "escape_ready", giver: "radio", main: true, turnIn: "home",
  requires: ["escape_survey", "escape_engine", "escape_fuel", "escape_navigation"],
  title: "Complete the Departure Checklist", brief: "Open Escape launch at the vault and complete the seaworthiness check.",
  offer: ["Hull, engine, fuel, navigation. One final check before we risk the open sea."],
  progress: "All assemblies must be installed before the seaworthiness check can pass.",
  done: ["The launch is seaworthy. All repairs are locked in.", "Next: activate the launch systems, move supplies to the dock and protect the boarding point."],
  tasks: [{ t: "act", act: "escape_seaworthy", n: 1, text: "Complete the seaworthiness check" }],
  rewards: [
    { t: "unlock", key: "story:launch-repaired", text: "Escape launch repaired" },
    { t: "unlock", key: "mission:final-evacuation", text: "Final evacuation mission unlocked" },
  ],
}, {
  id: "final_escape", giver: "radio", main: true, turnIn: "auto", requires: ["escape_ready"],
  title: "Leave the Island", brief: "Complete the final evacuation at the anchorage and board the repaired launch.",
  offer: ["One last run. Bring yourself home to somewhere that isn't this island."],
  progress: "Activate the launch, load supplies, protect the dock and board before time runs out.",
  done: ["The reef slips behind the stern. Dial's signal fades into open water.", "You left the island. This time, nobody is bringing you back."],
  tasks: [{ t: "extract", dest: "final-evacuation", via: "evacuation", n: 1, text: "Leave aboard the repaired launch" }],
  rewards: [{ t: "unlock", key: "story:escaped", text: "Island escape completed" }],
}];
