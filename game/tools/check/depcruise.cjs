// Import-cycle check (CODE_STANDARDS 5: never add an import cycle). Cycles that exist today are recorded in
// tools/check/baseline/cycles.json and only new ones fail. Type-only imports count too: a type cycle still ties
// two modules together for a reader.
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      comment: "This import closes a new cycle. Move the shared piece into its own module instead.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    exclude: { path: "node_modules" },
  },
};
