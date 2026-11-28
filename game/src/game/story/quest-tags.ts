// A task's conditions as tags beside its line (core/quest-data.ts text contract: the text names the action, the tags
// say how, the count says how many). Duckov's kill task draws its weapon, headshot and scene from the task's own fields
// the same way (D/Duckov.Quests.Tasks/QuestTask_KillCount.cs). Pure: the tracker (dialogue.ts) and the job log draw
// them. A tag is a weapon or rule in two words, or an area by its map name.
import type { TaskDef } from "../core/quest-data";
import type { GunClass } from "../combat/gun-types";
import { GUNS } from "../combat/guns";
import { AREA_LABELS, ZONES } from "../world/map/zones";

export type TaskTag = { k: "weapon" | "head" | "area" | "via"; text: string };

const CLASS_TAG: Record<GunClass, string> = {
  pistol: "Any pistol",
  smg: "Any SMG",
  rifle: "Any rifle",
  shotgun: "Any shotgun",
  sniper: "Any sniper",
  lmg: "Any LMG",
};
/** the ways out by name (the demo's two; ui/mapdata.ts names them on the map) */
const VIA_TAG: Record<string, string> = { hatch: "Hatch", boat: "Cove boat" };

function weaponTag(weapon: string) {
  if (weapon === "briefcase") return "Briefcase";
  if (weapon in CLASS_TAG) return CLASS_TAG[weapon as GunClass];
  return GUNS[weapon]?.name ?? weapon;
}
const areaName = (id: string) => (ZONES.find((z) => z.id === id) ?? AREA_LABELS.find((a) => a.id === id))?.name ?? id;

/** the tags for one task, in reading order (with what, how, where); none for a task without conditions */
export function taskTags(t: TaskDef): TaskTag[] {
  const out: TaskTag[] = [];
  if (t.t === "ko") {
    if (t.weapon) out.push({ k: "weapon", text: weaponTag(t.weapon) });
    if (t.headshot) out.push({ k: "head", text: t.headshot === "required" ? "Headshot" : "No headshot" });
    if (t.area) out.push({ k: "area", text: areaName(t.area) });
  }
  if (t.t === "extract" && t.via) out.push({ k: "via", text: VIA_TAG[t.via] ?? t.via });
  return out;
}
