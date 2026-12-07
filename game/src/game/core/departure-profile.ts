import type { SaveV1 } from "../contracts";
export function departureProfile(save: SaveV1, destination = "beach") {
  const engine = save.quests?.active.includes("escape_engine") && destination !== "final-evacuation";
  const final = destination === "final-evacuation", guarded = destination === "plantation" || !!engine;
  return { magazines: final ? 3 : guarded ? 2 : 1, medical: final ? 3 : guarded ? 2 : 1,
    title: final ? "Final evacuation preparation" : guarded ? "Guarded exploration preparation" : "Exploration preparation",
    threat: final ? "Expect dock reinforcement waves. Stock enough ammunition for repeated combat and keep medical supplies ready."
      : guarded ? "Expect armed guards and possible scavenger approaches. Bring extra compatible ammunition and healing."
      : "Scavengers can approach during longer exploration. Keep a reserve magazine and an extraction route in mind.",
    cargo: engine ? "Engine recovery may add 36 kg. Free backpack space and plan a route past a field shelter; sprinting stops while carrying the engine." : "" };
}
