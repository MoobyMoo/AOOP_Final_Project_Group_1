// What a button that costs bananas says (research/ux/AFFORDANCE_AUDIT.md 5.1; Moo, 2026-11-28: "what is clickable").
// A price alone reads as a price tag, so the verb comes first and the price after it: "Buy · 🍌 160". Duckov prints a
// price under the thing as a label and keeps it off the button (research/duckov-footage/frames/INDEX.md, 07:32).
// The lockbox's "Open · 🍌 40" (home/econ-fence.ts) was already this shape; every paid button now reads the same way.

/** the label of a button that spends bananas: the verb, then the price */
export const payLabel = (verb: string, cost: number) => `${verb} · 🍌 ${cost}`;
