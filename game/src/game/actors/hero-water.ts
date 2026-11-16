// The hero's own SwimState (actors/swim.ts), in a module with no other dependencies so the loot code, the raid and the
// controller can read it without an import cycle. A co-op player would hold a state of its own.
import { createSwimState } from "./swim";

export const heroSwim = createSwimState();
