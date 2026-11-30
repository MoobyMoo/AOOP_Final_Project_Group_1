// The shape of a job: its tasks, rewards and the giver's lines (core/quest-data.ts lists them; the text contract is
// in its header). Types only (split from quest-data.ts, code-health D).
export type NpcId = "sal" | "fence" | "radio" | "keeper" | "barney";
/** who a KO task wants (the demo's roster: ai/encounters.ts demoSpawns, world/map/wildlife.ts FAUNA_SPAWNS). any = any
 *  monkey or gorilla, the boss included, never an animal; wild / bandit / brute = that kind (bandit counts the Hired
 *  Guns, who are bandits on contract); boss = the foreman; hired = a Hired Gun; gunner = any armed enemy (an armed wild
 *  monkey or a Hired Gun); boar / croc = that animal; fauna = either */
export type KoKind = "any" | "wild" | "bandit" | "brute" | "boss" | "hired" | "gunner" | "boar" | "croc" | "fauna";
/** a KO task's qualifiers, each its own field (Duckov QuestTask_KillCount: weapon, requireHeadShot / withoutHeadShot,
 *  enemy type, scene). weapon: a gun id (combat/guns.ts GUNS), a gun class (GunClass: "pistol", "smg"...) or
 *  "briefcase". A weapon or headshot condition counts only KOs the local player landed; kind and area alone count any
 *  KO, as the shipped jobs always have */
type KoQualifiers = { weapon?: string; headshot?: "required" | "forbidden"; area?: string };
type TaskText = {
  /** the action, verb first, at most 8 words */
  text: string;
  /** the key or mouse action, shown as a keycap beside the line */
  key?: string;
  /** an authored map area for the pin while this task is current (story/quest-areas.ts) */
  at?: string;
};
export type TaskDef =
  | (TaskText & { t: "fetch"; item: string; n: number; noun: string; where?: string })
  /** via: the way out (world/extraction.ts ExitId; the demo has the hatch and the cove boat) */
  | (TaskText & { t: "extract"; dest?: string; via?: string; n: number })
  | (TaskText & { t: "visit"; area: string })
  /** `where` is the hint text (the text contract); `area` is the map area the KO must happen in (a zone id, as
   *  visit's) */
  | (TaskText & KoQualifiers & { t: "ko"; kind: KoKind; n: number; where?: string })
  | (TaskText & { t: "note"; note: string; where?: string })
  | (TaskText & { t: "build"; facility: string })
  /** a tutorial action, detected where it happens (story/tutorial.ts): walk, sprint, dash, deploy, open, take, reload,
   *  map, sell. Duckov's tasks for its guide's intro chain are the same kind of "do the thing once" checks */
  | (TaskText & { t: "act"; act: string; n: number });
/** unlock keys: dest:<destination id>, stock:<item id> (Sal's shop), fac:<facility id>, secret:<id>, npc:<id> (someone
 *  moves into the vault: research/look/vault/PROGRESSION.md). flag:salMovedIn sets the old save flag (Sal's shop opens
 *  and his neon sign lights) */
export type RewardDef =
  { t: "money"; n: number } | { t: "item"; item: string; n: number } | { t: "unlock"; key: string; text: string };
export type QuestDef = {
  id: string;
  giver: NpcId;
  title: string;
  /** one line for the job log, under the tasks */
  brief: string;
  /** the giver's pitch, the line while you're on it, and the thanks */
  offer: string[];
  progress: string;
  done: string[];
  /** finished quests this one needs (all of them) */
  requires: string[];
  /** where you hand it in: at home (the stash), to a raid NPC (from your pack), or "auto": it pays itself the moment
   *  its tasks are done, wherever you are (Duckov's Reward.AutoClaim; Uncle Barney's tutorial steps) */
  turnIn: "home" | "raid" | "auto";
  /** what you hand over, for the turn-in line ("Give Sal the radio parts"); a job with no items reports instead */
  deliver?: string;
  /** a tutorial step (Uncle Barney's intro chain): accepted and paid automatically, in order */
  tutorial?: boolean;
  /** the critical path (STORY_BIBLE.md section 7, starred): always offered, never held back by the side-job cap */
  main?: boolean;
  /** offered only once Barney's tutorial is finished or skipped (his own jobs after it) */
  afterTutorial?: boolean;
  /** lines for when every task but the last is done (a quest with a scripted last step: Follow the Crate) */
  almost?: string[];
  tasks: TaskDef[];
  rewards: RewardDef[];
  /** Dial's radio tip when you start a raid with this job tracked (a toast: at most 14 words) */
  hint?: string;
};
