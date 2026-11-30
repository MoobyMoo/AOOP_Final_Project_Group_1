import { rolldown } from "rolldown";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Game modules import their CSS. rolldown 1.2 stopped bundling CSS and fails on it, and these bundles never applied
 * it anyway (older rolldown wrote it to a separate file nothing loaded), so each CSS import becomes an empty module.
 */
export const ignoreCss = {
  name: "ignore-css",
  resolveId(source) {
    if (/\.css(\?.*)?$/.test(source)) return { id: "\0ignored-css", moduleSideEffects: false };
  },
  load(id) {
    if (id === "\0ignored-css") return "export {};";
  },
};

export async function loadModule(input, name) {
  const directory = process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks";
  await mkdir(directory, { recursive: true });
  const file = resolve(directory, `${name}.mjs`);
  const bundle = await rolldown({ input, platform: "node", plugins: [ignoreCss] });
  try {
    await bundle.write({ file, format: "esm", banner: 'globalThis.location ??= { search: "" };' });
  } finally {
    await bundle.close();
  }
  return import(pathToFileURL(file).href);
}
