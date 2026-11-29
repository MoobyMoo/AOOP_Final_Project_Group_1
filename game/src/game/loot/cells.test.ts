// Cell positions (loot/cells.ts): Duckov's numbered pack positions over our compact lists.
import { reconcile, sortInto } from "./cells";
import { own, withCount } from "./instances";
import { insertStack, splitStack } from "./stacks";

let checks = 0;
const ok = (cond: boolean, what: string) => {
  checks++;
  if (!cond) throw new Error(what);
};
const a = own("banana"),
  b = own("plank"),
  c = own("bandage");
// an untouched list: cell i is items[i]
let cells = reconcile([], [a, b, c], 6);
ok(
  cells.length === 6 && cells[0] === a && cells[1] === b && cells[2] === c && !cells[3],
  "fresh cells follow the list",
);
// taking the middle one leaves a hole; the others keep their cells
cells = reconcile(cells, [a, c], 6);
ok(cells[0] === a && cells[1] === null && cells[2] === c, "a removed item leaves a hole");
// a new item fills the first hole
const d = own("rope");
cells = reconcile(cells, [a, c, d], 6);
ok(cells[1] === d, "a new item takes the first free cell");
// using one of a stack keeps the rest in the same cell (the string changes, its units don't)
const stack = withCount(own("bandage"), 3);
cells = reconcile([null, null, null, stack], [stack], 6);
const [, rest] = splitStack(stack, 1);
cells = reconcile(cells, [rest!], 6);
ok(cells[3] === rest, "a stack that lost a unit stays in its cell");
// a pickup merged into a stack keeps that stack's cell
const nails = withCount(own("plank"), 2),
  list = [nails];
cells = reconcile([null, nails], list, 4);
insertStack(list, own("plank"));
cells = reconcile(cells, list, 4);
ok(cells[1] === list[0] && cells[0] === null, "a merged-into stack keeps its cell");
// a smaller bag: an item past the end moves into the first free cell
cells = reconcile([a, null, null, null, b], [a, b], 3);
ok(cells.length === 3 && cells[1] === b, "a shrunk grid re-places what fell off the end");
// more items than cells: the grid grows rather than losing one
cells = reconcile([], [a, b, c], 2);
ok(cells.length === 3 && cells[2] === c, "overflow is never dropped");
// sort keeps locked cells
const sorted = sortInto([a, null, b, c], [c, a], 4, new Set([2]));
ok(sorted[0] === c && sorted[1] === a && sorted[2] === b && !sorted[3], "sort fills unlocked cells and keeps locks");
console.log(`Cells self-test: PASS (${checks} checks)`);
