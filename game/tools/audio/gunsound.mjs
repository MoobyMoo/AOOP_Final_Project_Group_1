// Each gun's shot rendered offline the way core/audio.ts gunShot voices it, measured and drawn (gun identity,
// 2026-11-21; Moo: "sound effects too right"). Per gun: the player's own shot up close (core at the gun's rate and
// tone, the action at mechAt, the tail at its gain and ring cap, MIX gains), and the same gun heard at 30 u (near
// layers falling off through the distance low-pass, the class's distant layer taking over). Take 1 of each layer, no
// pitch jitter, so a render is repeatable. Writes, per gun, a wav (listening only, outside git), a waveform and
// spectrum strip, and one sheet; prints and saves the numbers (LUFS, peak, brightness, decay).
//   node tools/audio/gunsound.mjs [outdir] [wavdir]
//   outdir: research/look/gun_identity/sound    wavdir: ~/Workspace/General/work/gun-identity-2026-11-21/sound
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { rolldown } from "rolldown";

const OUT = process.argv[2] ?? "research/look/gun_identity/sound";
const WAV = process.argv[3] ?? join(homedir(), "Workspace/General/work/gun-identity-2026-11-21/sound");
const SFX = "public/audio/sfx";
const SR = 44100;
mkdirSync(OUT, { recursive: true });
mkdirSync(WAV, { recursive: true });

const entry = `
  export { GUNS, GUN_IDS } from "./src/game/combat/guns";
  export * from "./src/game/core/audio-guns";
  export { MIX } from "./src/game/core/audio-mix";
`;
const bundle = await rolldown({
  input: "gs-entry",
  platform: "node",
  logLevel: "silent",
  plugins: [
    {
      name: "gs-entry",
      resolveId: (id) => (id === "gs-entry" ? id : undefined),
      load: (id) => (id === "gs-entry" ? entry : undefined),
    },
  ],
});
const { output } = await bundle.generate({ format: "esm", codeSplitting: false });
await bundle.close();
globalThis.location ??= { search: "" };
const D = await import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString("base64")}`);
// (before the gun identity pass there was no kitOf export: the class kit with the row's action overrides)
const kitOf = D.kitOf ?? ((s) => ({ ...D.GUN_KITS[s.set], ...(s.mech ? { mech: s.mech, mechAt: s.mechAt } : {}) }));
const manifest = JSON.parse(readFileSync(join(SFX, "manifest.json"), "utf8"));

const run = (args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r;
};
const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const WEIGHT = {
  pistol: "light",
  smg: "light",
  zapper: "light",
  rifle: "mid",
  lmg: "mid",
  shotgun: "heavy",
  sniper: "heavy",
};
const FAR = { light: "distLight", mid: "distHeavy", heavy: "distHeavy" };
const take = (kind) => (manifest[kind]?.length ? join(SFX, manifest[kind][0]) : null);

/** one layer as an ffmpeg input + filter chain: rate, tone, gain, delay, ring cap with the 60 ms fade */
function layer(i, kind, { gain, rate = 1, at = 0, hp = 0, lp = 0, max, can = false }) {
  const m = D.MIX[kind] ?? { g: 0.5 };
  const cap = max ?? m.max ?? 99;
  const f = [`[${i}:a]aformat=sample_rates=${SR}:channel_layouts=mono`];
  if (rate !== 1) f.push(`asetrate=${Math.round(SR * rate)}`, `aresample=${SR}`);
  if (lp) f.push(`lowpass=f=${lp}:t=q:w=0.6`);
  if (hp) f.push(`highpass=f=${hp}:t=q:w=0.6`);
  // the player's own suppressed shot: core/audio.ts SHOT_TONE, a 1300 Hz low-pass (Q 0.5) at 0.42
  if (can) f.push(`lowpass=f=1300:t=q:w=0.5`, `volume=0.42`);
  f.push(`atrim=0:${cap}`, `afade=t=out:st=${Math.max(0, cap - 0.06)}:d=0.06`, `volume=${(m.g * gain).toFixed(4)}`);
  if (at > 0) f.push(`adelay=${Math.round(at * 1000)}`);
  f.push(`apad=whole_dur=3.5[l${i}]`);
  return f.join(",");
}
/** render one gun at a distance (0 = the player's own shot) to a wav */
function render(def, dist, file) {
  const s = def.sound,
    kit = kitOf(s),
    rate = s.rate ?? 1;
  const near = s.gain / (1 + (dist / 12) ** 2),
    farW = s.gain * sstep(8, 30, dist) * (1 - 0.6 * sstep(40, 80, dist));
  const lpDist = dist < 3 ? 0 : 18000 * Math.pow(1500 / 18000, sstep(4, 45, dist));
  // the gun's low-pass and the distance low-pass in series: the lower one is what is heard
  const lowest = (...hz) => Math.min(...hz.filter((v) => v > 0), Infinity);
  const tone = (extraLp) => ({ hp: s.hp ?? 0, lp: Number.isFinite(lowest(s.lp, extraLp)) ? lowest(s.lp, extraLp) : 0 });
  const L = [];
  if (near > 0.01) {
    const can = dist === 0 && !!def.suppressed;
    L.push([kit.core, { gain: near * (s.coreGain ?? 1), rate, can, ...tone(lpDist) }]);
    if (dist < 15 && kit.mech)
      L.push([kit.mech, { gain: near * (s.mechGain ?? 1), at: kit.mechAt ?? 0.03, lp: lpDist }]);
    if (kit.tail) {
      const g = near * (s.tailGain ?? 1) * (1 + 0.5 * sstep(6, 25, dist));
      L.push([kit.tail, { gain: g, rate, at: 0.01, max: s.tail, can, ...tone(lpDist) }]);
    }
  }
  if (def.sound.set !== "zapper" && farW > 0.01) {
    const w = FAR[WEIGHT[s.set]];
    L.push([w, { gain: farW, at: 0.02 }]);
  }
  const ins = L.filter(([k]) => take(k));
  const args = ins.flatMap(([k]) => ["-i", take(k)]);
  const chains = ins.map(([k, o], i) => layer(i, k, o));
  const mix = `${ins.map((_, i) => `[l${i}]`).join("")}amix=inputs=${ins.length}:normalize=0:duration=longest,atrim=0:3.5[o]`;
  // the master bus: core/audio.ts master gain 0.7 (the compressor after it is left out: it only acts on stacks)
  run([...args, "-filter_complex", `${chains.join(";")};${mix};[o]volume=0.7[m]`, "-map", "[m]", "-ar", SR, file]);
}
/** loudness (EBU R128 integrated and max momentary) and true peak of a wav */
function loudness(file) {
  const r = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"],
    {
      encoding: "utf8",
    },
  );
  const txt = r.stderr,
    sum = txt.slice(txt.lastIndexOf("Summary:"));
  const num = (re) => Number((re.exec(sum) ?? [])[1]);
  const moms = [...txt.matchAll(/ M:\s*(-?[\d.]+)/g)].map((x) => Number(x[1]));
  return { lufsI: num(/I:\s+(-?[\d.]+) LUFS/), momMax: Math.max(...moms), truePeak: num(/Peak:\s+(-?[\d.]+) dBFS/) };
}
/** the samples of a wav (mono float) */
function pcm(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", file, "-f", "f32le", "-ac", "1", "-"], {
    maxBuffer: 64 << 20,
  });
  const b = r.stdout;
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
}
/** brightness (spectral centroid, Hz, over the loudest 100 ms), low share (< 250 Hz) and decay (s from the peak to
 *  -30 dB in 10 ms RMS frames) */
function features(x) {
  const hop = Math.round(SR * 0.01),
    rms = [];
  for (let i = 0; i + hop <= x.length; i += hop) {
    let e = 0;
    for (let j = i; j < i + hop; j++) e += x[j] * x[j];
    rms.push(Math.sqrt(e / hop));
  }
  const pk = rms.indexOf(Math.max(...rms)),
    top = rms[pk];
  let end = pk;
  while (end < rms.length - 1 && rms[end] > top * 10 ** (-30 / 20)) end++;
  const N = 4096,
    start = Math.max(0, pk * hop - 512),
    re = new Float64Array(N),
    im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft(re, im);
  let num = 0,
    den = 0,
    low = 0;
  for (let k = 1; k < N / 2; k++) {
    const mag = Math.hypot(re[k], im[k]),
      hz = (k * SR) / N;
    num += hz * mag;
    den += mag;
    if (hz < 250) low += mag;
  }
  return { centroid: Math.round(num / den), lowShare: +(low / den).toFixed(3), decay: +((end - pk) * 0.01).toFixed(2) };
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(a * k),
          s = Math.sin(a * k),
          p = i + k,
          q = p + len / 2;
        const tr = re[q] * c - im[q] * s,
          ti = re[q] * s + im[q] * c;
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
      }
  }
}

const rows = [];
for (const id of D.GUN_IDS) {
  const def = D.GUNS[id],
    own = join(WAV, `${id}.wav`),
    far = join(WAV, `${id}_30u.wav`);
  render(def, 0, own);
  render(def, 30, far);
  const L = loudness(own),
    F = features(pcm(own)),
    Lf = loudness(far),
    Ff = features(pcm(far));
  const s = def.sound,
    kit = kitOf(s);
  rows.push({
    id,
    name: def.name,
    cls: def.cls,
    recipe: {
      set: s.set,
      core: kit.core,
      mech: kit.mech ?? null,
      mechAt: kit.mechAt ?? null,
      tail: kit.tail ?? null,
      rate: s.rate ?? 1,
      hp: s.hp ?? 0,
      lp: s.lp ?? 0,
      coreGain: s.coreGain ?? 1,
      mechGain: s.mechGain ?? 1,
      tailGain: s.tailGain ?? 1,
      ring: s.tail,
    },
    own: { ...L, ...F },
    at30u: { ...Lf, ...Ff },
  });
  const png = join(OUT, `${id}.png`);
  run([
    "-i",
    own,
    "-filter_complex",
    [
      "[0:a]atrim=0:2.5,asplit[a][b]",
      "[a]showwavespic=s=640x120:colors=0xf6d36b:scale=sqrt[w]",
      "[b]showspectrumpic=s=640x200:legend=0:scale=log:fscale=log:color=magma[s]",
      `[w]drawtext=text='${def.name} (${def.cls})':x=8:y=6:fontcolor=white:fontsize=18[wt]`,
      "[s]scale=640:200[ss]",
      "[wt][ss]vstack[o]",
    ].join(";"),
    "-map",
    "[o]",
    "-frames:v",
    "1",
    png,
  ]);
  const r = rows.at(-1);
  console.log(
    `${id.padEnd(20)} ${r.own.lufsI} LUFS (M max ${r.own.momMax}), TP ${r.own.truePeak} dBFS, centroid ${r.own.centroid} Hz, ` +
      `low ${r.own.lowShare}, decay ${r.own.decay} s | 30 u: ${r.at30u.lufsI} LUFS, centroid ${r.at30u.centroid} Hz`,
  );
}
spawnSync("magick", [
  "montage",
  ...D.GUN_IDS.map((id) => join(OUT, `${id}.png`)),
  "-tile",
  "4x",
  "-geometry",
  "+6+6",
  "-background",
  "#1b1420",
  join(OUT, "sound_sheet.png"),
]);
writeFileSync(join(OUT, "sound.json"), JSON.stringify(rows, null, 1) + "\n");
console.log(`wrote ${OUT}/sound_sheet.png, sound.json; wavs in ${WAV}`);
