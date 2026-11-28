// Notes and the Keeper's mark in a raid (code-health D, split from story/raid.ts): reading a note (and what it
// reveals), the story toasts, and the Keeper's map mark.
import { G } from "../core/state";
import { hud } from "../ui/hud";
import { commitSave } from "../core/save";
import { sfx } from "../core/audio";
import { jobsOf, qs, questEvent, questOf, unlocked, type QuestNotice } from "../core/quests";
import { itemType } from "../loot/instances";
import { itemDef } from "../loot/items";
import { esc } from "./dialogue";
import { guide, questGuide } from "./guidance";
import { markOf, poseMark } from "./marks";
import { NOTES, CACHE_LABEL, READS_AS } from "../loot/storyitems";
import { localPlayer } from "../core/players";
import { storyRun } from "./raid-state";
import { raidCtx } from "./keeper";

export function keeperMark(dt: number) {
  const me = localPlayer();
  if ((storyRun.markT -= dt) <= 0) {
    storyRun.markT = 0.5;
    storyRun.keeperWork = jobsOf(G.save, "keeper", me.pack).some((j) => j.st === "available" || j.st === "ready");
    storyRun.keeperPrimary = guide(G.save, raidCtx()).npc === "keeper";
  }
  poseMark(
    markOf("keeper"),
    storyRun.keeper!.rig.root,
    storyRun.keeper!.rig.sockets.head,
    storyRun.keeperWork || storyRun.keeperPrimary,
    storyRun.keeperPrimary,
    G.time,
  );
}
export function notify(list: QuestNotice[]) {
  if (!list.length) return;
  storyRun.dirty = true;
  for (const n of list) {
    if (n.ready) {
      // the banner says what finishing it takes from here: extract and hand it in, or hand it over at the camp
      const q = questOf(n.quest)!;
      hud.banner(`Job ready: ${n.title}`, esc(questGuide(G.save, q, raidCtx()).action));
      sfx("rare");
    } else
      hud.toast(
        `◆ <b>${esc(n.title)}</b> · ${esc(n.text)}${n.need > 1 ? ` <b class="num">${n.have}/${n.need}</b>` : " ✔"}`,
      );
  }
  storyRun.trackT = 0;
}
/** a note was clicked in the loot or Tab screen (lootHooks.read) */
export function readNote(inst: string) {
  const type = READS_AS[itemType(inst)] ?? itemType(inst),
    first = !qs(G.save).notes.includes(type);
  const list = questEvent(G.save, { t: "note", note: type });
  // a note that gives away a hiding place marks it on your map (and the cache is there from the next raid)
  const reveals = NOTES.find((n) => n.id === type)?.reveals;
  if (reveals && !unlocked(G.save, `cache:${reveals}`)) {
    qs(G.save).unlocks.push(`cache:${reveals}`);
    storyRun.dirty = true;
    if (G.scene === "raid")
      hud.toast(`📍 Marked on your map: <b>${esc(CACHE_LABEL[reveals])}</b>. It'll be there next raid.`);
  }
  if (first) {
    storyRun.dirty = true;
    sfx("ui");
    if (!list.length && G.scene === "raid")
      hud.toast(`📜 Note read: <b>${esc(itemDef(type).name)}</b>. Kept in your job log.`, "note");
  }
  notify(list);
  if (G.scene !== "raid" && storyRun.dirty) {
    storyRun.dirty = false;
    try {
      G.save = commitSave(G.save);
    } catch {
      // the write failed (storage full or blocked): the progress stays in memory, and the next save writes it
    }
  }
}
