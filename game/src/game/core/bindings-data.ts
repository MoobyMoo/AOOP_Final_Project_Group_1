// The action map's defaults: every action the player can bind, its group in Settings > Controls, the scene it works
// in, and its default keyboard/mouse slots and controller button. Keys are KeyboardEvent.code values (the physical key,
// so WASD stays WASD on any layout) or "Mouse0".."Mouse4"; buttons are the W3C standard gamepad mapping, "b0".."b16".
// Keyboard defaults are DESIGN 12's Duckov-style PC set (LMB fire, RMB aim, Space dash, Shift sprint, V melee, E/F
// interact, R reload, Q heal, M map) plus the J/K/L keyboard-only cluster for trackpads (DESIGN 4). The job log moved
// from J to Tab (UI v6 build, STATUS 2026-11-20), and back to J in the vault (2026-11-28) when Tab became the pack
// everywhere, as in Duckov (Moo: "the backpack isnt accessible in the bunker... the controls are different then
// duckov"). Shoot's J alternate is a raid key, so the vault's J means one thing; the menu bar's Jobs tab is a click
// or LB/RB away from the pack too. View opens the pack in a raid and the job log in the vault.
// Controller defaults are twin-stick: left stick move, right stick aim (both fixed), triggers aim and fire.
export type Ctx = "any" | "raid" | "vault";
export type Group = "Movement" | "Combat" | "Inventory" | "Interface";
export type ActionDef = {
  id: string;
  label: string;
  group: Group;
  ctx: Ctx;
  key: string | null;
  alt: string | null;
  pad: string | null;
  /** controller scope when it differs from the keyboard's */
  padCtx?: Ctx;
  /** fixed: shown but not rebindable (Esc opens the menu; the sticks move and aim) */
  lock?: boolean;
  /** keyboard only (kept off the Controller tab) */
  kbOnly?: boolean;
  /** controller only (kept off the Keyboard tab) */
  padOnly?: boolean;
};

const a = (
  id: string,
  label: string,
  group: Group,
  ctx: Ctx,
  key: string | null,
  alt: string | null,
  pad: string | null,
  extra: Partial<ActionDef> = {},
): ActionDef => ({ id, label, group, ctx, key, alt, pad, ...extra });

export const ACTIONS: readonly ActionDef[] = [
  a("up", "Move up", "Movement", "any", "KeyW", "ArrowUp", null, { kbOnly: true }),
  a("left", "Move left", "Movement", "any", "KeyA", "ArrowLeft", null, { kbOnly: true }),
  a("down", "Move down", "Movement", "any", "KeyS", "ArrowDown", null, { kbOnly: true }),
  a("right", "Move right", "Movement", "any", "KeyD", "ArrowRight", null, { kbOnly: true }),
  a("move", "Move", "Movement", "any", null, null, "LS", { lock: true, padOnly: true }),
  a("sprint", "Sprint", "Movement", "any", "ShiftLeft", "ShiftRight", "b10"),
  a("dash", "Dash", "Movement", "any", "Space", "KeyL", "b1"),
  a("point", "Aim direction", "Combat", "raid", null, null, "RS", { lock: true, padOnly: true }),
  a("fire", "Shoot", "Combat", "raid", "Mouse0", "KeyJ", "b7"),
  a("aim", "Aim", "Combat", "raid", "Mouse2", null, "b6"),
  a("reload", "Reload", "Combat", "raid", "KeyR", null, "b2"),
  a("melee", "Melee", "Combat", "raid", "KeyV", "KeyK", "b5"),
  a("gun1", "Gun 1", "Combat", "raid", "Digit1", null, null),
  a("gun2", "Gun 2", "Combat", "raid", "Digit2", null, null),
  a("swap", "Switch gun", "Combat", "raid", null, null, "b3"),
  a("heal", "Heal", "Combat", "raid", "KeyQ", null, "b4"),
  a("cancel", "Cancel an action", "Combat", "raid", "KeyX", null, "b13"),
  a("kbaim", "Aim with keys", "Combat", "raid", "KeyT", null, null, { kbOnly: true }),
  a("use", "Interact", "Inventory", "any", "KeyE", "KeyF", "b0"),
  a("pack", "Open pack", "Inventory", "any", "Tab", null, "b8", { padCtx: "raid" }),
  a("q3", "Quick slot 3", "Inventory", "raid", "Digit3", null, "b14"),
  a("q4", "Quick slot 4", "Inventory", "raid", "Digit4", null, "b15"),
  a("q5", "Quick slot 5", "Inventory", "raid", "Digit5", null, null),
  a("q6", "Quick slot 6", "Inventory", "raid", "Digit6", null, null),
  a("q7", "Quick slot 7", "Inventory", "raid", "Digit7", null, null),
  a("q8", "Quick slot 8", "Inventory", "raid", "Digit8", null, null),
  a("map", "Map", "Interface", "raid", "KeyM", null, "b12"),
  a("camp", "Camp and shelter", "Interface", "raid", "KeyH", null, null, { kbOnly: true }),
  a("mini", "Minimap", "Interface", "raid", "KeyN", null, "b11"),
  a("jobs", "Job log", "Interface", "vault", "KeyJ", null, "b8"),
  a("build", "Build", "Interface", "vault", "KeyB", null, "b3"),
  a("menu", "Menu", "Interface", "any", "Escape", null, "b9", { lock: true }),
];

/** the quick-slot actions in slot order (the HUD's slots 3-8) */
export const QUICK_ACTIONS = ["q3", "q4", "q5", "q6", "q7", "q8"] as const;
