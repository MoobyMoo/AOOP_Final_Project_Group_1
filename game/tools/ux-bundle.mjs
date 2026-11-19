import { rolldown } from "rolldown";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function loadModule(input, name) {
  const directory = process.env.UX_OUT ?? "/tmp/bv-astra-ux-checks";
  await mkdir(directory, { recursive: true });
  const file = resolve(directory, `${name}.mjs`);
  const bundle = await rolldown({ input, platform: "node" });
  try {
    await bundle.write({ file, format: "esm", banner: 'globalThis.location ??= { search: "" };' });
  } finally {
    await bundle.close();
  }
  return import(pathToFileURL(file).href);
}
