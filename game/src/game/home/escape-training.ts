import { G } from "../core/state";
import type { TrainingResult } from "./training-records";
import { actionsOf } from "../core/bindings";
import { cap } from "../ui/glyphs";
import { head } from "./plate";
import { createEscapeTraining, stepEscapeTraining, trainingSight, TRAINING_COVER, TRAINING_SUPPLY, TRAINING_EXIT } from "./escape-training-state";
import { TRAINING_SCENARIOS, trainingPerformance, type TrainingScenario } from "./escape-training-state";

export function escapeTrainingHtml() {
  return `${head("Training course · Escape the danger zone", "Independent simulation · Your real supplies are safe")}` +
    `<nav class="training-buttons" aria-label="Training scenarios">${Object.entries(TRAINING_SCENARIOS).map(([id, scenario]) => `<button class="v6-btn" data-escape-scenario="${id}" aria-pressed="${id === "breakout"}">${scenario.name}</button>`).join("")}</nav>` +
    `<p data-escape-brief>${TRAINING_SCENARIOS.breakout.description}</p>` +
    `<p>Walls block movement and bullets; break enemy sight before crossing open ground. Every scenario uses independent practice supplies.</p>` +
    `<p>Movement keys · ${cap("sprint")} sprint · ${cap("fire")} fire · ${cap("reload")} reload · ${cap("heal")} practice first aid (one use).</p>` +
    `<p>Hold ${cap("use")} beside the supply crate for 1 second, then inside the extraction ring for 3 seconds. Taking damage interrupts either action. Red warning lines mean an enemy is preparing to fire.</p>` +
    `<canvas data-escape-training width="800" height="420" tabindex="0" aria-label="Escape training: cover, armed patrols, mission supplies and extraction"></canvas>` +
    `<p data-escape-metrics></p><p data-training-guide role="status">Review the objective, then press Start simulation. No real equipment, health, ammunition or inventory will be used.</p>` +
    `<p data-training-best role="status"></p><p data-escape-feedback></p><section class="training-performance" data-escape-performance hidden aria-live="polite"></section><div class="training-buttons"><button class="v6-btn pri" data-escape-start>Start simulation</button>` +
    `<button type="button" class="v6-btn" data-training-pause disabled>Pause simulation</button><button class="v6-btn" data-training-reset>Restart scenario</button><button class="v6-btn" data-close>Close</button></div>`;
}

export function mountEscapeTraining(root: HTMLElement, onComplete?: (result: TrainingResult) => void) {
  const canvas = root.querySelector<HTMLCanvasElement>("[data-escape-training]")!, ctx = canvas.getContext("2d")!;
  const guide = root.querySelector<HTMLElement>("[data-training-guide]")!, metrics = root.querySelector<HTMLElement>("[data-escape-metrics]")!;
  const feedback = root.querySelector<HTMLElement>("[data-escape-feedback]")!, start = root.querySelector<HTMLButtonElement>("[data-escape-start]")!;
  const performancePanel = root.querySelector<HTMLElement>("[data-escape-performance]")!;
  const pause=root.querySelector<HTMLButtonElement>("[data-training-pause]")!;
  let paused=false;
  const setPaused=(value:boolean)=>{paused=value;keys.clear();held=false;last=performance.now();pause.textContent=value?"Resume simulation":"Pause simulation";pause.setAttribute("aria-pressed",String(value));};
  let renderedPerformance = "";
  let state = createEscapeTraining(), aimX = 650, aimY = 190, held = false, completed = false, saveError = "", last = performance.now();
  const keys = new Set<string>(), controller = new AbortController(), listen = { signal: controller.signal };
  const restart = () => {
    setPaused(false);state = createEscapeTraining(state.scenario); state.phase = "active"; held = completed = false; saveError = ""; keys.clear();
    start.hidden = true; last = performance.now(); canvas.focus();
  };
  start.addEventListener("click", restart, listen);
  pause.addEventListener("click",()=>{if(state.phase!=="active")return;setPaused(!paused);if(!paused)canvas.focus();},listen);
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&state.phase==="active")setPaused(true);},listen);
  root.querySelector("[data-training-reset]")?.addEventListener("click", restart, listen);
  root.querySelectorAll<HTMLButtonElement>("[data-escape-scenario]").forEach(button => button.addEventListener("click", () => {
    const scenario = button.dataset.escapeScenario as TrainingScenario;
    if (!Object.hasOwn(TRAINING_SCENARIOS, scenario)) return;
    setPaused(false);state = createEscapeTraining(scenario); held = completed = false; saveError = ""; keys.clear(); start.hidden = false;
    root.querySelector("[data-escape-brief]")!.textContent = TRAINING_SCENARIOS[scenario].description;
    root.querySelectorAll<HTMLButtonElement>("[data-escape-scenario]").forEach(tab => tab.setAttribute("aria-pressed", String(tab === button)));
  }, listen));
  window.addEventListener("keydown", event => {
    if (event.code === "Escape" || (event.target as Element)?.closest?.("input,textarea,select")) return;
    const actions = actionsOf(event.code).filter(action => ["up", "down", "left", "right", "fire", "reload", "use", "heal", "sprint", "pack"].includes(action));
    if (!actions.length) return;
    event.preventDefault(); event.stopImmediatePropagation();
    for (const action of actions) keys.add(action);
  }, { ...listen, capture: true });
  window.addEventListener("keyup", event => { for (const action of actionsOf(event.code)) keys.delete(action); }, listen);
  window.addEventListener("blur", () => { if(state.phase==="active")setPaused(true);else{keys.clear();held=false;} }, listen);
  canvas.addEventListener("pointermove", event => {
    const rect = canvas.getBoundingClientRect(); aimX = (event.clientX - rect.left) / rect.width * 800; aimY = (event.clientY - rect.top) / rect.height * 420;
  }, listen);
  canvas.addEventListener("pointerdown", event => {
    event.preventDefault(); canvas.focus(); if (actionsOf(`Mouse${event.button}`).includes("fire")) held = true;
  }, listen);
  window.addEventListener("pointerup", () => { held = false; }, listen);
  canvas.addEventListener("contextmenu", event => event.preventDefault(), listen);
  const text = (value: string, x: number, y: number, color = "#fff3d0", size = 13) => {
    ctx.fillStyle = color; ctx.font = `600 ${size}px sans-serif`; ctx.fillText(value, x, y);
  };
  const circle = (x: number, y: number, radius: number, color: string) => {
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  };
  const frame = (now: number) => {
    if (!root.isConnected) { controller.abort(); return; }
    const dt = (now - last) / 1000; last = now;
    const best=G.save.trainingBests?.[state.scenario];
    root.querySelector("[data-training-best]")!.textContent=best?`Personal best: ${best.score}/100 · ${best.seconds}s · ${TRAINING_SCENARIOS[state.scenario].name}`:"No successful record for this scenario yet.";
    pause.disabled=state.phase!=="active";
    if(!paused)stepEscapeTraining(state, { x: Number(keys.has("right")) - Number(keys.has("left")), y: Number(keys.has("down")) - Number(keys.has("up")),
      sprint: keys.has("sprint"), fire: held || keys.has("fire"), reload: keys.has("reload"), use: keys.has("use"), heal: keys.has("heal"), aimX, aimY }, dt);
    if (state.phase === "escaped" && !completed) {
      completed = true;
      try { onComplete?.({ seconds: Math.floor(state.time), accuracy: state.shots ? Math.round(state.hits / state.shots * 100) : 0, scenario:state.scenario, score:trainingPerformance(state).score }); }
      catch { saveError = "Escape succeeded, but the completion record could not be saved. You can retry."; }
    }
    ctx.fillStyle = "#172d32"; ctx.fillRect(0, 0, 800, 420);
    ctx.strokeStyle = "#264248";
    for (let x = 0; x < 800; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 420); ctx.stroke(); }
    for (let y = 0; y < 420; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(800, y); ctx.stroke(); }
    ctx.fillStyle = "#ae40312b"; ctx.fillRect(310, 0, 490, 190); text("GUARDED CHECKPOINT", 480, 23, "#f9ad99");
    circle(TRAINING_EXIT.x, TRAINING_EXIT.y, TRAINING_EXIT.r, state.supply ? "#386caa" : "#294d65");
    text("EXTRACT", 695, 354); text("3 s hold", 700, 373, "#c7e7ff", 11);
    if (!state.supply) {
      ctx.fillStyle = "#e5c66c"; ctx.fillRect(646, 61, 28, 28); ctx.strokeStyle = "#674d21"; ctx.strokeRect(646, 61, 28, 28);
      text("SUPPLIES", 626, 108, "#ffe7a5");
    }
    const destination = state.supply ? TRAINING_EXIT : TRAINING_SUPPLY;
    ctx.setLineDash([5, 7]); ctx.strokeStyle = "#ffe7a54d"; ctx.beginPath(); ctx.moveTo(state.x, state.y); ctx.lineTo(destination.x, destination.y); ctx.stroke(); ctx.setLineDash([]);
    for (const cover of TRAINING_COVER) {
      ctx.fillStyle = "#786c52"; ctx.fillRect(cover.x, cover.y, cover.w, cover.h);
      ctx.fillStyle = "#ac9a72"; ctx.fillRect(cover.x, cover.y, cover.w, 6); text("COVER", cover.x + 3, cover.y + 22, "#eee3c1", 10);
    }
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) { circle(enemy.x, enemy.y, 10, "#354641"); continue; }
      if (enemy.alert > 0 && trainingSight(enemy.x, enemy.y, state.x, state.y)) {
        ctx.strokeStyle = enemy.alert >= 1 ? "#ff715d" : "#e9b45e"; ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.moveTo(enemy.x, enemy.y); ctx.lineTo(state.x, state.y); ctx.stroke(); ctx.setLineDash([]);
      }
      circle(enemy.x, enemy.y, 14, enemy.alert > .5 ? "#df6559" : "#c39259");
      text(enemy.alert > .5 ? "!" : "?", enemy.x - 3, enemy.y + 4, "#221814");
      ctx.fillStyle = "#72bf93"; ctx.fillRect(enemy.x - 12, enemy.y - 23, enemy.hp * 12, 4);
    }
    for (const shot of state.bullets) circle(shot.x, shot.y, shot.enemy ? 3 : 2, shot.enemy ? "#ff8c72" : "#ffe785");
    circle(state.x, state.y, 12, state.invulnerable > 0 ? "#ffbaa0" : "#76d0ed");
    const direction = Math.atan2(aimY - state.y, aimX - state.x);
    ctx.strokeStyle = "#e0f7ff"; ctx.beginPath(); ctx.moveTo(state.x, state.y); ctx.lineTo(state.x + Math.cos(direction) * 25, state.y + Math.sin(direction) * 25); ctx.stroke();
    const progress = state.supply ? state.extract / 3 : state.search;
    if (progress > 0) { ctx.strokeStyle = "#f5d66e"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(state.x, state.y, 19, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
    if (state.phase !== "active" || paused) {
      ctx.fillStyle = "#08131bbd"; ctx.fillRect(0, 0, 800, 420);
      text(paused?"SIMULATION PAUSED":state.phase === "briefing" ? "RECOVER SUPPLIES → ESCAPE" : state.phase === "escaped" ? "EXTRACTION SUCCESSFUL" : "TRAINING FAILED", 215, 195, "#fff1b7", 23);
      text(paused?"Press Resume simulation below":state.phase === "briefing" ? "Press Start simulation below" : "Restart the scenario to practise another route", 240, 228, "#def1f7", 14);
    }
    metrics.textContent = `${TRAINING_SCENARIOS[state.scenario].name} · Practice health ${Math.max(0, state.hp)}/100 · Stamina ${Math.round(state.stamina)} · ${state.reload ? "Reloading…" : `Ammo ${state.rounds}/8`} · First aid ${state.medkits} · Time ${Math.max(0, Math.ceil(TRAINING_SCENARIOS[state.scenario].seconds - state.time))}s${state.scenario === "cargo" && state.supply ? " · Heavy cargo: sprint unavailable" : ""}`;
    const instruction = paused?"Simulation paused. Your practice health and timer are frozen. Resume when ready.":state.phase === "briefing" ? "Press Start simulation. Everything used here is practice equipment."
      : state.phase === "failed" ? `${state.reason}. Retry: use cover to break sight and watch your stamina before crossing open ground.`
      : state.phase === "escaped" ? saveError || `Escaped in ${Math.floor(state.time)}s · Damage taken ${state.damage} · Cover blocked ${state.coveredShots} enemy shots. No real supplies were consumed.`
      : state.supply ? `Supplies secured. Reach the blue ring and hold Interact for 3 seconds. ${state.extract > 0 ? `Extracting ${Math.min(3, state.extract).toFixed(1)}/3s` : "Taking damage resets extraction."}`
      : "Reach the yellow mission crate. Hold Interact for 1 second; evade patrols or fight from cover.";
    if (guide.textContent !== instruction) guide.textContent = instruction;
    feedback.textContent = state.phase === "active" ? state.notice : "";
    const finished = state.phase === "escaped" || state.phase === "failed";
    performancePanel.hidden = !finished;
    if (finished) {
      const result = trainingPerformance(state);
      const html = `<h3>★ ${result.rating} · ${result.score}/100</h3><p>Time ${state.time.toFixed(1)}s · Damage ${state.damage} · Shots stopped by cover ${state.coveredShots}</p>` +
        `<p>Score: safe extraction, speed, damage avoided and cover protection. Failure requires a retry.</p><ul>${result.tips.map(tip => `<li>${tip}</li>`).join("")}</ul>`;
      if (html !== renderedPerformance) { performancePanel.innerHTML = html; renderedPerformance = html; }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
