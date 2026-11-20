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
    },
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
