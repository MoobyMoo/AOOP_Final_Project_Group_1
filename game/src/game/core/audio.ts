// Game SFX. Recorded samples (ElevenLabs, G1.5 row 02) are the voice of every action; there is no synth fallback (the
// old synth recipes were removed once every kind had takes; research/audio/QUEUE.md lists the set).
// Mix rules (research/duckov-re/POLISH_FINDINGS.md, the gunshot layering and hit-confirm roles):
//  - one sample per kind is picked at random and never the same take twice in a row, with a small pitch jitter, so
//    repeats don't machine-gun; pickups/cash climb in pitch for repeats inside 0.25 s (research/idle-arcade rule 5)
//  - the shot is three layers mixed at runtime: core crack, slide mechanism a beat later, and the tail
//  - each kind has a voice cap; the oldest voice is cut with a short fade when the cap is hit
//  - three buses (sfx, ui, music) into one compressor so music can duck under combat later
import { tuneObject } from "./tune";
import { cosmeticRandom } from "./rngs";
import { HumKind, MIX, Sfx, StepKind } from "./audio-mix";
import { GunSet, GunSound, kitOf, toneAt } from "./audio-guns";
let ctx: AudioContext | null = null,
  master: GainNode | null = null,
  loaded = false,
  out: DynamicsCompressorNode | null = null;
let sfxBus: GainNode | null = null,
  uiBus: GainNode | null = null;
/** the gunshot's crack and tail go through this lowpass + gain before the sfx bus, so a suppressor can make the shot
 *  quieter and duller without a second sample set (G1.5 row 36). The slide mechanism layer skips it: a suppressor
 *  does not quiet the action. */
let shotLp: BiquadFilterNode | null = null,
  shotGain: GainNode | null = null;
/** shot tone (?tune "suppressor"): open = no suppressor; suppressed = the cutoff (Hz) and the level it plays at */
const SHOT_TONE = { suppressed: 0, cutoff: 1300, level: 0.42, q: 0.5 };
tuneObject(
  "suppressor",
  SHOT_TONE,
  {
    cutoff: { min: 300, max: 8000, step: 50, label: "suppressed shot lowpass (Hz)" },
    level: { min: 0.05, max: 1, step: 0.01, label: "suppressed shot level" },
    q: { min: 0.1, max: 4, step: 0.05, label: "lowpass Q" },
  },
  { onChange: () => applyShotTone(), note: "suppressor sound (core/audio.ts; on while a suppressor is fitted)" },
);
/** a suppressor is fitted (combat/gunstats.ts calls this when the attachments change) */
export function setShotSuppressed(on: boolean) {
  SHOT_TONE.suppressed = on ? 1 : 0;
  applyShotTone();
}
function applyShotTone() {
  if (!ctx || !shotLp || !shotGain) return;
  const t = ctx.currentTime,
    on = SHOT_TONE.suppressed > 0;
  shotLp.frequency.setTargetAtTime(on ? SHOT_TONE.cutoff : 20000, t, 0.01);
  shotLp.Q.setTargetAtTime(on ? SHOT_TONE.q : 0.0001, t, 0.01);
  shotGain.gain.setTargetAtTime(on ? SHOT_TONE.level : 1, t, 0.01);
}
/** the gain the shot's crack plays at right now (capture tools measure the suppressor with this) */
/** capture handle (tools/gunfeel.mjs): an analyser tapped off the sfx bus (it only listens) */
(globalThis as unknown as { __audio: object }).__audio = {
  tap(shotOnly = false) {
    const src = shotOnly ? shotGain : sfxBus;
    if (!ctx || !src) return null;
    const a = ctx.createAnalyser();
    a.fftSize = 2048;
    src.connect(a);
    return a;
  },
  ctx: () => ctx,
  tone: SHOT_TONE,
  /** the final mix as a MediaStream (tools/g15 audio clip: MediaRecorder over exactly what the speakers get) */
  stream() {
    if (!ctx || !out) return null;
    const d = ctx.createMediaStreamDestination();
    out.connect(d);
    return d.stream;
  },
};
export let musicBus: GainNode | null = null;
export function audioCtx() {
  return ctx;
}
/** player volume settings, 0..1 per bus (persisted; the settings menu calls this) */
export const DEFAULT_VOLUME = {master:1,sfx:1,ui:1,music:1};
export const VOLUME = {
  ...DEFAULT_VOLUME,
  ...(JSON.parse(globalThis.localStorage?.getItem("bv_volume") ?? "{}") as Partial<
    Record<"master" | "sfx" | "ui" | "music", number>
  >),
};
const BUS_BASE = { master: 0.7, sfx: 1, ui: 0.8, music: 0.5 };
export function setVolume(bus: keyof typeof VOLUME, v: number) {
  if(!Number.isFinite(v))return;
  if(bus==="master"&&v===0&&VOLUME.master>0)globalThis.localStorage?.setItem("bv_unmuted_master",String(VOLUME.master));
  VOLUME[bus] = Math.min(1, Math.max(0, v));
  globalThis.localStorage?.setItem("bv_volume", JSON.stringify(VOLUME));
  applyVolume();
}
export function resetAudioVolume(){
  for(const bus of Object.keys(DEFAULT_VOLUME) as (keyof typeof DEFAULT_VOLUME)[])setVolume(bus,DEFAULT_VOLUME[bus]);
  globalThis.localStorage?.removeItem("bv_unmuted_master");
}
export function toggleMasterMute(){
  const remembered=Number(globalThis.localStorage?.getItem("bv_unmuted_master"));
  setVolume("master",VOLUME.master>0?0:Number.isFinite(remembered)&&remembered>0&&remembered<=1?remembered:1);
}
// ?tune "audio": the same four buses (the setting persists through setVolume, not the tune store)
tuneObject(
  "audio",
  VOLUME,
  {
    master: { min: 0, max: 1, step: 0.01 },
    sfx: { min: 0, max: 1, step: 0.01, label: "effects" },
    ui: { min: 0, max: 1, step: 0.01, label: "interface" },
    music: { min: 0, max: 1, step: 0.01 },
  },
  {
    persist: false,
    onChange: (k, v) => setVolume(k as keyof typeof VOLUME, v),
    note: "bus volumes (core/audio.ts; the settings menu writes the same values)",
  },
);
function applyVolume() {
  if (!ctx) return;
  const t = ctx.currentTime;
  for (const [bus, node] of [
    ["master", master],
    ["sfx", sfxBus],
    ["ui", uiBus],
    ["music", musicBus],
  ] as const)
    node?.gain.setTargetAtTime(BUS_BASE[bus] * VOLUME[bus], t, 0.03);
}
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.7;
    const comp = (out = ctx.createDynamicsCompressor());
    comp.threshold.value = -14;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain();
    uiBus = ctx.createGain();
    musicBus = ctx.createGain();
    sfxBus.gain.value = 1;
    uiBus.gain.value = 0.8;
    musicBus.gain.value = 0.5;
    sfxBus.connect(master);
    uiBus.connect(master);
    musicBus.connect(master);
    applyVolume();
    shotLp = ctx.createBiquadFilter();
    shotLp.type = "lowpass";
    shotGain = ctx.createGain();
    shotLp.connect(shotGain).connect(sfxBus);
    applyShotTone();
    void loadSamples();
  }
  if (ctx.state === "suspended") void ctx.resume();
} // council fix round D: tactical and surface roles
const combo: Record<string, { n: number; t: number }> = {},
  warned = new Set<string>();
/** play a sound; vol scales it (e.g. by distance) */
export function sfx(kind: Sfx, vol = 1) {
  if (!ctx || !master || vol <= 0.01) return;
  const now = ctx.currentTime,
    c = (combo[kind] ??= { n: 0, t: 0 });
  c.n = now - c.t < 0.25 ? c.n + 1 : 0;
  c.t = now;
  if (!playSample(kind, vol, c.n) && import.meta.env.DEV && loaded && !warned.has(kind)) {
    warned.add(kind);
    console.warn(`sfx "${kind}" has no samples`);
  }
}

// ---- dialogue voices ----
/** who speaks: each voice is a set of short gibberish grains (ElevenLabs, research/audio/QUEUE.md) */
export type Voice = "barney" | "sal" | "fence" | "dial" | "wren" | "foreman";
const VOICE_SFX: Record<Voice, Sfx> = {
  barney: "murmurBarney",
  sal: "murmurSal",
  fence: "murmurFence",
  dial: "murmurDial",
  wren: "murmurWren",
  foreman: "murmurForeman",
};
/** the shortest gap between two murmur grains: Duckov's DialogueUI blips on every revealed character, which reads
 *  as chatter at our reveal speed, so we blip at most every MURMUR_GAP seconds instead */
const MURMUR_GAP = 0.085;
let murmurAt = -1;
/** one murmur grain for a revealed character; call it from the typewriter reveal, it rate-limits itself */
export function murmur(voice: Voice) {
  if (!ctx) return;
  if (ctx.currentTime - murmurAt < MURMUR_GAP) return;
  murmurAt = ctx.currentTime;
  sfx(VOICE_SFX[voice]);
}
const jit = (k: string) => 1 + (cosmeticRandom() - 0.5) * 2 * (MIX[k as keyof typeof MIX]?.jit ?? 0);
/** how a sound reaches the ear (combat/acoustics.ts acousticAt): metres from the listener, screen pan -1..1, indoors,
 *  and own = the player's own gun (only that one goes through the suppressor filter) */
export type Acoustic = { dist: number; pan: number; interior: boolean; own?: boolean };
const HERE: Acoustic = { dist: 0, pan: 0, interior: false, own: true };
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** the gun's weight, for the shared interior tails and distant layers (one set serves several classes) */
const WEIGHT: Record<GunSet, "light" | "mid" | "heavy"> = {
  pistol: "light",
  smg: "light",
  zapper: "light",
  rifle: "mid",
  lmg: "mid",
  shotgun: "heavy",
  sniper: "heavy",
};
const IN_TAIL = { light: "tailInLight", mid: "tailInMid", heavy: "tailInHeavy" } as const;
const FAR = { light: "distLight", mid: "distHeavy", heavy: "distHeavy" } as const;
/** a place in the mix: a stereo pan, then (near) a low-pass that closes with distance. far is the pan alone */
function placeAt(ac: Acoustic, out: AudioNode) {
  const pan = ctx!.createStereoPanner();
  pan.pan.value = ac.pan;
  pan.connect(out);
  if (ac.dist < 3) return { near: pan as AudioNode, far: pan as AudioNode };
  const lp = ctx!.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 0.5;
  lp.frequency.value = 18000 * Math.pow(1500 / 18000, sstep(4, 45, ac.dist)); // 18 kHz up close, 1.5 kHz at 45 u
  lp.connect(pan);
  return { near: lp as AudioNode, far: pan as AudioNode };
}
/** a gunshot voiced for one gun, where it is: core crack (rotating takes, never the same twice running), the action a
 *  beat later, and a tail. Indoors the class tail gives way to a short boomy interior tail. With distance the near
 *  layers fall off and close down through a low-pass while the gun's distant layer (a muffled report with a long roll)
 *  fades in, so a far shot sounds far rather than just quiet; the whole shot sits at its place in the stereo field.
 *  The player's own gun (own) keeps the suppressor filter on its crack and tail; the action never goes through it */
export function gunShot(sound: GunSound, vol = 1, ac: Acoustic = HERE) {
  if (!ctx || !master || vol <= 0.01) return;
  const kit = kitOf(sound),
    core = pickBuf(kit.core);
  if (!core) return;
  const w = WEIGHT[sound.set],
    at = placeAt(ac, ac.own && shotLp ? shotLp : sfxBus!);
  const near = (vol * sound.gain) / (1 + (ac.dist / 12) ** 2); // inverse-square-ish: half at 12 u, a tenth at 36 u
  // the distant report takes over
  const farW = vol * sound.gain * sstep(8, 30, ac.dist) * (1 - 0.6 * sstep(40, 80, ac.dist));
  if (near > 0.01) {
    const rate = sound.rate ?? 1,
      toned = toneAt(ctx, sound, at.near);
    voice(kit.core, core, near * (sound.coreGain ?? 1), rate * jit(kit.core), 0, toned);
    const mech = ac.dist < 15 && kit.mech && pickBuf(kit.mech);
    if (mech)
      voice(
        kit.mech!,
        mech,
        near * (sound.mechGain ?? 1),
        jit(kit.mech!),
        kit.mechAt ?? 0.03,
        ac.own ? sfxBus! : at.near,
      );
    const tk = ac.interior ? (pickBuf(IN_TAIL[w]) ? IN_TAIL[w] : IN_TAIL.mid) : kit.tail,
      tail = tk && pickBuf(tk);
    if (tail)
      voice(
        tk!,
        tail,
        near *
          (ac.interior ? 1 : (sound.tailGain ?? 1)) *
          (0.6 + 0.4 * Math.min(1, vol)) *
          (ac.interior ? 1 : 1 + 0.5 * sstep(6, 25, ac.dist)),
        (ac.interior ? 1 : rate) * jit(tk!),
        0.01,
        ac.interior ? at.near : toned,
        ac.interior ? undefined : sound.tail,
      );
  }
  const far = sound.set !== "zapper" && farW > 0.01 && pickBuf(FAR[w]);
  if (far) voice(FAR[w], far, farW, jit(FAR[w]), 0.02, at.far);
}
/** a one-shot placed in the stereo field (a flyby from the side it passed on) */
export function sfxAt(kind: Sfx, vol: number, pan: number) {
  if (!ctx || !master || vol <= 0.01) return;
  const buf = pickBuf(kind);
  if (!buf) return;
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  p.connect(UI_KINDS.has(kind) ? uiBus! : sfxBus!);
  voice(kind, buf, vol, jit(kind), 0, p);
}
/** the casing landing, by the ground under the shooter: brass on hard floors (stone, cave), a woody tock on planks, a
 *  dull thud on soft ground (sand, dirt, grass, mud), a plop in water */
export function shellOn(ground: string) {
  const kind =
    ground === "plank"
      ? "shellWood"
      : ground === "stone" || ground === "cave"
        ? "shell"
        : ground === "water"
          ? null
          : "shellSoft";
  if (kind) sfx(kind);
}
/** a reload stage for one gun (combat/reload.ts): "open" | "out" | "in" | "close" | "round"; a stage the kit has no
 *  layer for is silent */
export function gunReload(sound: GunSound, stage: "open" | "out" | "in" | "close" | "round") {
  if (!ctx || !master) return;
  const k = kitOf(sound)[stage],
    buf = k && pickBuf(k);
  if (buf) voice(k!, buf, 1, jit(k!), 0, sfxBus!);
}
/** the empty-gun click: light for pistols, SMGs and the zapper, heavy for long guns */
export function gunDry(sound: GunSound) {
  if (!ctx || !master) return;
  const k = kitOf(sound).dry,
    buf = pickBuf(k);
  if (buf) voice(k, buf, 1, jit(k), 0, sfxBus!);
}
const hums: Partial<Record<HumKind, { src: AudioBufferSourceNode; g: GainNode }>> = {};
/** a factory line's hum at `level` 0..1 (distance falloff and whether it runs; 0 fades it out and stops it) */
export function factoryHum(kind: HumKind, level: number) {
  if (!ctx || !sfxBus) return;
  let h = hums[kind];
  if (!h && level > 0.005) {
    const buf = pickBuf(kind);
    if (!buf) return;
    const src = ctx.createBufferSource(),
      g = ctx.createGain();
    src.buffer = buf;
    src.loop = true;
    g.gain.value = 0;
    src.connect(g).connect(sfxBus);
    src.start(0, cosmeticRandom() * buf.duration);
    h = hums[kind] = { src, g };
  }
  if (!h) return;
  h.g.gain.setTargetAtTime(level * (MIX[kind]?.g ?? 0.1), ctx.currentTime, 0.25);
  if (level <= 0.005 && h.g.gain.value < 0.002) {
    h.src.stop();
    delete hums[kind];
  }
}
/** silence every factory hum at once (leaving the bunker) */
export function stopFactoryHums() {
  for (const k of Object.keys(hums) as HumKind[]) {
    hums[k]!.src.stop();
    delete hums[k];
  }
}
/** a footstep on the given ground (world/map/types Ground); falls back to the generic step while that surface has no
 *  takes */
export function stepOn(ground: string | undefined, vol = 1) {
  const kind = ("step" + (ground ?? "dirt")[0].toUpperCase() + (ground ?? "dirt").slice(1)) as StepKind;
  if (!ctx || vol <= 0.01 || !BUFS[kind]?.length) {
    sfx("step", vol);
    return;
  }
  const m = MIX[kind]!;
  voice(kind, pickBuf(kind)!, vol, 1 + (cosmeticRandom() - 0.5) * 2 * (m.jit ?? 0), 0, sfxBus!);
}
const UI_KINDS = new Set<string>(["ui", "pick", "rare", "cash", "buy", "pop", "nope", "tick", "pencilTick"]);
const BUFS: Record<string, AudioBuffer[]> = {};
const last: Record<string, number> = {};
const voices: Record<string, { src: AudioBufferSourceNode; g: GainNode }[]> = {};
/** public/audio/sfx/manifest.json is written by tools/audio/build_sfx.mjs: { kind: ["kind_1.mp3", ...] } */
async function loadSamples() {
  try {
    const base = `${import.meta.env.BASE_URL}audio/sfx/`;
    const man = (await (await fetch(base + "manifest.json")).json()) as Record<string, string[]>;
    await Promise.all(
      Object.entries(man).flatMap(([kind, files]) =>
        files.map(async (f, i) => {
          const buf = await ctx!.decodeAudioData(await (await fetch(base + f)).arrayBuffer());
          (BUFS[kind] ??= [])[i] = buf;
        }),
      ),
    );
    for (const k in BUFS) BUFS[k] = BUFS[k].filter(Boolean);
  } catch (e) {
    console.warn("sfx samples unavailable", e);
  }
  loaded = true;
}
function pickBuf(kind: string): AudioBuffer | null {
  const list = BUFS[kind];
  if (!list?.length) return null;
  let i = Math.floor(cosmeticRandom() * list.length);
  if (list.length > 1 && i === last[kind]) i = (i + 1 + Math.floor(cosmeticRandom() * (list.length - 1))) % list.length;
  last[kind] = i;
  return list[i];
}
function voice(kind: string, buf: AudioBuffer, vol: number, rate: number, at: number, bus: AudioNode, maxLen?: number) {
  const m0 = MIX[kind as keyof typeof MIX] ?? { g: 0.5 },
    m = maxLen ? { ...m0, max: maxLen } : m0,
    cap = m.cap ?? 3,
    vs = (voices[kind] ??= []);
  while (vs.length >= cap) {
    const old = vs.shift()!;
    old.g.gain.setTargetAtTime(0, ctx!.currentTime, 0.012);
    old.src.stop(ctx!.currentTime + 0.06);
  }
  const src = ctx!.createBufferSource(),
    g = ctx!.createGain();
  src.buffer = buf;
  src.playbackRate.value = rate;
  g.gain.value = m.g * vol;
  src.connect(g).connect(bus);
  const t0 = ctx!.currentTime + at,
    len = Math.min(buf.duration / rate, m.max ?? 99);
  if (len < buf.duration / rate) {
    g.gain.setValueAtTime(m.g * vol, t0 + len - 0.06);
    g.gain.linearRampToValueAtTime(0, t0 + len);
  }
  src.start(t0);
  src.stop(t0 + len + 0.01);
  const rec = { src, g };
  vs.push(rec);
  src.onended = () => {
    const j = vs.indexOf(rec);
    if (j >= 0) vs.splice(j, 1);
  };
}
function playSample(kind: Sfx, vol: number, combo: number): boolean {
  const bus = (UI_KINDS.has(kind) ? uiBus : sfxBus)!;
  const rate = (k: string) => {
    const m = MIX[k as keyof typeof MIX];
    return m?.climb ? 1 + Math.min(combo * 0.045, 0.8) : 1 + (cosmeticRandom() - 0.5) * 2 * (m?.jit ?? 0);
  };
  if (kind === "shot") {
    const core = pickBuf("shotCore");
    if (!core) return false;
    voice("shotCore", core, vol, rate("shotCore"), 0, shotLp ?? bus);
    const mech = pickBuf("shotMech");
    if (mech) voice("shotMech", mech, vol, rate("shotMech"), 0.035, bus);
    const tail = pickBuf("shotTail");
    if (tail) voice("shotTail", tail, vol * (0.6 + 0.4 * vol), rate("shotTail"), 0.01, shotLp ?? bus);
    return true;
  }
  const buf = pickBuf(kind) ?? (kind === "step" ? pickBuf("stepDirt") : null);
  if (!buf) return false;
  voice(kind, buf, vol, rate(kind), 0, bus);
  return true;
}
