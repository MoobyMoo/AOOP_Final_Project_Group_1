// The cosmetic layer (UI v6 phase 3; the mockup's Creator: Face and Your suit): how YOUR kit looks. The bound pieces
// (loot/equipment-data.ts BOUND_KIT: the bowler, the shades, the satchel) keep their slots and their stats, so play is
// unchanged; this record only picks what each draws as, and its colours. Found gear in a slot covers it while worn.
// Lives on the look as look.x.kit (actors/look.ts LookExt), save version 3 (core/save.ts). Saves up to v2 kept the
// colours as look.x.gear[slot]: sanitizeKit moves them here.
import type { WearSlot } from "../contracts";

const HATS = ["bowler", "none"] as const;
const GLASSES = ["shades", "round", "wide", "halfrim", "none"] as const;
const BAGS = ["satchel", "none"] as const;
type Piece<S extends string> = { style: S; main?: string; accent?: string };
export type Kit = {
  hat?: Piece<(typeof HATS)[number]>;
  glasses?: Piece<(typeof GLASSES)[number]>;
  bag?: Piece<(typeof BAGS)[number]>;
};
type KitPart = keyof Kit;
/** which kit piece a slot's bound item is */
const KIT_PART: Partial<Record<WearSlot, KitPart>> = { head: "hat", face: "glasses", back: "bag" };
const STYLES: Record<KitPart, readonly string[]> = { hat: HATS, glasses: GLASSES, bag: BAGS };
/** the wearables.glb node each style draws (Astra's creator looks: research/look/creator/), null for None */
const MESH: Record<string, string | null> = {
  bowler: "bowler",
  shades: "shades",
  round: "c_round",
  wide: "c_wide",
  halfrim: "c_halfrim",
  satchel: "satchel",
  none: null,
};
/** the bound item each kit piece stands for (loot/equipment-data.ts BOUND_KIT) */
const BOUND: Record<KitPart, string> = { hat: "bowler", glasses: "shades", bag: "satchel" };

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : undefined);
const hex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);

function piece(part: KitPart, raw: Raw | undefined) {
  if (!raw) return undefined;
  const styles = STYLES[part],
    style = styles.includes(raw.style as string) ? (raw.style as string) : styles[0];
  const out: Raw = { style };
  if (hex(raw.main)) out.main = hex(raw.main);
  if (hex(raw.accent)) out.accent = hex(raw.accent);
  return out;
}
/** a kit from a look's raw x (a save, a share code): look.x.kit, or a v2-and-older look.x.gear's tints on the bound
 *  pieces. Only the pieces it names; undefined when there are none (the defaults are the brand Businessman) */
export function sanitizeKit(kitRaw: unknown, legacyGear?: unknown): Kit | undefined {
  const k = obj(kitRaw),
    g = obj(legacyGear);
  const out: Raw = {};
  for (const part of ["hat", "glasses", "bag"] as const) {
    const slot = (Object.keys(KIT_PART) as WearSlot[]).find((s) => KIT_PART[s] === part)!;
    const p = piece(part, obj(k?.[part]) ?? obj(g?.[slot]));
    if (p) out[part] = p;
  }
  return Object.keys(out).length ? (out as Kit) : undefined;
}
/** every piece filled in: what the creator shows and the rig reads */
export function kitOf(x: { kit?: Kit }): Required<Kit> {
  const k = x.kit ?? {};
  return {
    hat: k.hat ?? { style: "bowler" },
    glasses: k.glasses ?? { style: "shades" },
    bag: k.bag ?? { style: "satchel" },
  };
}
/** what the rig draws for the item in a slot: your bound piece as your kit's style (null: nothing), anything else as
 *  itself. kit null = a rig with no kit (an enemy, a review page) */
export function kitMesh(kit: Required<Kit> | null, slot: WearSlot, id: string): string | null {
  const part = KIT_PART[slot];
  if (!kit || !part || BOUND[part] !== id) return id;
  return MESH[kit[part].style] ?? null;
}
/** the colours the creator set for the piece drawn in a slot (found gear keeps its own: none) */
export function kitTint(kit: Required<Kit> | null, slot: WearSlot, id: string | null) {
  const part = KIT_PART[slot];
  if (!kit || !part || !id || BOUND[part] !== id) return undefined;
  return kit[part];
}
