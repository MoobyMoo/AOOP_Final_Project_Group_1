// Lint rules for maintainability (CODE_STANDARDS.md). Violations that predate the rules live in
// eslint-suppressions.json, so only new ones fail: a file may not gain a violation of a rule it already breaks.
// After fixing old violations, shrink the record with `npx eslint --prune-suppressions`.
import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const maintainability = {
  plugins: { "@stylistic": stylistic },
  rules: {
    // CODE_STANDARDS 1: one statement per line, 120 characters at most
    "@stylistic/max-len": [
      "error",
      { code: 120, ignoreUrls: true, ignoreRegExpLiterals: true, ignoreStrings: true, ignoreTemplateLiterals: true },
    ],
    "@stylistic/max-statements-per-line": ["error", { max: 1 }],
    // CODE_STANDARDS 2: past about 400 lines, split by responsibility
    "max-lines": ["error", { max: 400, skipBlankLines: true, skipComments: true }],
  },
};

// CODE_STANDARDS 6, co-op prep (src/game/core/players.ts): no new single-player assumptions. The hero's state lives on
// a Player; the simulation is handed its player, the AI picks one with targetFor(), and only view and input code
// asks for localPlayer(). Randomness is named: simRandom() or cosmeticRandom() (core/rngs.ts).
const HERO_FIELDS =
  "pp|vel|hp|maxHp|stamina|alive|rig|gun|fx|aimYaw|aimPoint|moveYaw|pack|gear|slot|loaded|reserve|mag|ammo|intent|" +
  "useItem|equipping|rollT|meleeT|reloadT|sprinting|zipping|extract|discovered|area|log|lootCtx|iframes|painT";
const heroRules = [
  {
    selector: `MemberExpression[object.name='G'][property.name=/^(${HERO_FIELDS})$/]`,
    message:
      "The hero's state is on its Player (core/players.ts): use the player you were handed, or localPlayer() in view and input code.",
  },
  {
    selector:
      "MemberExpression[object.type='MemberExpression'][object.object.name='G'][object.property.name='players'][computed=true]",
    message:
      "Don't pick a player by index: use the player you were handed, targetFor() in the AI, or localPlayer() in view and input code.",
  },
  {
    selector: "MemberExpression[object.name='Math'][property.name='random']",
    message:
      "Name the kind of randomness: simRandom() changes the game, cosmeticRandom() only the look (core/rngs.ts).",
  },
];
const noLocalPlayerInSim = {
  selector: "CallExpression[callee.name='localPlayer']",
  message: "The simulation acts on the player it is given, and the AI picks one with targetFor() (core/players.ts).",
};

const unusedVars = {
  args: "after-used",
  argsIgnorePattern: "^_",
  varsIgnorePattern: "^_",
  caughtErrors: "none",
  ignoreRestSiblings: true,
};

export default defineConfig([
  globalIgnores(["node_modules/", "dist/", "research/", "spikes/", "concept/", "mockups/", "public/", "playlogs/"]),
  {
    files: ["src/**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.recommended, maintainability],
    languageOptions: { globals: globals.browser },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", unusedVars],
      "no-restricted-syntax": ["error", ...heroRules],
    },
  },
  {
    // the simulation's folders: no reaching for "the" hero (the view and sound parts of combat are exempt)
    files: ["src/game/ai/**/*.ts", "src/game/combat/**/*.ts", "src/game/actors/player*.ts"],
    ignores: [
      "src/game/combat/feedback.ts",
      "src/game/combat/laser.ts",
      "src/game/combat/acoustics.ts",
      "**/*.test.ts",
    ],
    rules: { "no-restricted-syntax": ["error", ...heroRules, noLocalPlayerInSim] },
  },
  {
    // the two homes of the rules above
    files: ["src/game/core/players.ts", "src/game/core/rngs.ts", "src/game/core/state.ts", "src/game/dev/legacy-g.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
  {
    files: ["tools/**/*.{js,mjs}", "*.config.{js,mjs,ts}"],
    extends: [js.configs.recommended, maintainability],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      "no-unused-vars": ["error", unusedVars],
    },
  },
  {
    files: ["tools/**/*.ts", "vite.config.ts"],
    extends: [js.configs.recommended, tseslint.configs.recommended, maintainability],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", unusedVars],
    },
  },
]);
