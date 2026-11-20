// What kind of placed thing a glitch-hunt owner is: nature (the forest and scatter) or a forest edge piece.
import { natureTypes } from "../../world/kit_nature";
import type { Own } from "./core";

// ---------------------------------------------------------------- 1. ground contact
/** nature kit kinds (planted below their origin on purpose: never "buried"; understory is walk-through by design) */
let NAT: Set<string> | null = null;
export const isNature = (k: string) => (NAT ??= new Set(natureTypes().map((t) => t.type))).has(k);
/** visual-only pieces past a walkable edge: the island's edge band and the forest masses' front row */
export const isEdge = (w: Own) => w.o.src === "edge" || w.o.src === "forest";
