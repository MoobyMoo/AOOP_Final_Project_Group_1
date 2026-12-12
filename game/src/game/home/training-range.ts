import type { TrainingResult } from "./training-records";
import { actionsOf } from "../core/bindings";
import { cap } from "../ui/glyphs";
import { head } from "./plate";
import "./training-range.css";
import { escapeTrainingHtml, mountEscapeTraining } from "./escape-training";

export const trainingRangeHtml = (course = false, trial = false) => course && !trial ? escapeTrainingHtml() : `${head(trial ? "Companion trial" : course ? "Training course" : "Practice range", "No items or ammunition are spent")}` +
  (trial ? `<p>Within 75 seconds: hit 10 targets, move 250 steps, and reload once. Success grants 120 XP to incubating eggs and fed active companions. Companion rewards cost 20 hunger. Reward available once per save each day.</p>` : "") +
  (course ? `<p>${cap("use")} interacts with supplies and extraction. ${cap("pack")} opens the practice pack.</p>` : "") +
  `<p>Move with your movement keys, aim with the pointer, and use ${cap("fire")} to shoot. ${cap("reload")} reloads. Targets reset after a hit.</p>` +
  `<canvas data-training width="800" height="380" tabindex="0" aria-label="Practice range with moving targets"></canvas>` +
  `<p data-training-guide role="status"></p>` +
  `<div class="training-pack" data-training-pack hidden><p>Practice pack: ammunition and a vest.</p><button class="v6-btn" data-training-equip>Equip practice vest</button></div>` +
  `<p data-training-status></p><div class="training-buttons"><button class="v6-btn" data-training-reset>Reset session</button>` +
  `<button class="v6-btn" data-close>Close</button></div>`;

export function mountTrainingRange(root: HTMLElement, course = false, onComplete?: (result: TrainingResult) => void, trial = false) {
  if (course && !trial) { mountEscapeTraining(root, onComplete); return; }
  const canvas = root.querySelector<HTMLCanvasElement>("[data-training]")!;
  const context = canvas.getContext("2d")!;
  const status = root.querySelector<HTMLElement>("[data-training-status]")!;
  const guide = root.querySelector<HTMLElement>("[data-training-guide]")!;
  const pack = root.querySelector<HTMLElement>("[data-training-pack]")!;
  const lessons = ["1 / 6 · Move at least 120 steps using your movement keys.", "2 / 6 · Hit three targets. Aim with the pointer and fire.",
    "3 / 6 · Reload your magazine.", "4 / 6 · Move to the green supply box and press Interact.",
    "5 / 6 · Open your practice pack, then equip the vest.", "6 / 6 · Move to the blue extraction zone and hold Interact for two seconds.",
    "Course complete! You are ready to prepare a real raid. Close this panel to return to the vault."];
  let step = 0, distanceWalked = 0, reloads = 0, collected = false, equipped = false, extractTime = 0, packOpen = false;
  let trialFinished = false;
  let trialResult = "";
  const controller = new AbortController();
  const keys = new Set<string>();
  const blocks = [{ x: 280, y: 35, w: 45, h: 105 }, { x: 280, y: 240, w: 45, h: 105 }];
  const targets = [{ x: 540, y: 85, hit: 0 }, { x: 650, y: 190, hit: 0 }, { x: 540, y: 295, hit: 0 }];
  const bullets: { x: number; y: number; dx: number; dy: number; t: number }[] = [];
  let x = 90, y = 190, aimX = 650, aimY = 190, rounds = 8, reload = 0, cooldown = 0;
  let shots = 0, hits = 0, elapsed = 0, held = false, last = performance.now();
  function reset() {
    x = 90; y = 190; rounds = 8; reload = 0; cooldown = 0; shots = hits = elapsed = 0;
    bullets.length = 0;
    for (const target of targets) target.hit = 0;
    step = 0; distanceWalked = reloads = extractTime = 0; collected = equipped = packOpen = false; pack.hidden = true;
    trialFinished = false; trialResult = "";
  }
  const reloading = () => { if (!reload && rounds < 8) { reload = 1.1; reloads++; } };
  const listen = { signal: controller.signal };
  window.addEventListener("keydown", (event) => {
    if (event.code === "Escape" || (event.target as Element)?.closest?.("button")) return;
    for (const action of actionsOf(event.code)) {
      if (["up", "down", "left", "right", "fire", "reload", "use", "pack"].includes(action)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        keys.add(action);
        if (action === "reload") reloading();
        if (action === "pack" && course && step === 4 && !event.repeat) { packOpen = !packOpen; pack.hidden = !packOpen; }
      }
    }
  }, { ...listen, capture: true });
  window.addEventListener("keyup", (event) => { for (const action of actionsOf(event.code)) keys.delete(action); }, listen);
  window.addEventListener("blur", () => { keys.clear(); held = false; }, listen);
  canvas.addEventListener("pointermove", (event) => {
    const rect = canvas.getBoundingClientRect();
    aimX = (event.clientX - rect.left) * 800 / rect.width;
    aimY = (event.clientY - rect.top) * 380 / rect.height;
  }, listen);
  canvas.addEventListener("pointerdown", (event) => {
    if (actionsOf(`Mouse${event.button}`).includes("fire")) held = true;
    canvas.focus();
    event.preventDefault();
  }, listen);
  window.addEventListener("pointerup", () => { held = false; }, listen);
  canvas.addEventListener("contextmenu", (event) => event.preventDefault(), listen);
  root.querySelector("[data-training-reset]")?.addEventListener("click", reset, listen);
  root.querySelector("[data-training-equip]")?.addEventListener("click", () => {
    if (course && collected) { equipped = true; packOpen = false; pack.hidden = true; canvas.focus(); }
  }, listen);
  const blocked = (px: number, py: number) => blocks.some((b) => px > b.x - 12 && px < b.x + b.w + 12 && py > b.y - 12 && py < b.y + b.h + 12);
  function frame(now: number) {
    if (!root.isConnected) { controller.abort(); return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
    cooldown = Math.max(0, cooldown - dt);
    if (reload > 0) { reload = Math.max(0, reload - dt); if (!reload) rounds = 8; }
    let mx = Number(keys.has("right")) - Number(keys.has("left"));
    let my = Number(keys.has("down")) - Number(keys.has("up"));
    const length = Math.hypot(mx, my) || 1;
    mx = mx / length * 150 * dt; my = my / length * 150 * dt;
    const beforeX = x, beforeY = y;
    if (!blocked(x + mx, y)) x = Math.max(15, Math.min(785, x + mx));
    if (!blocked(x, y + my)) y = Math.max(15, Math.min(365, y + my));
    distanceWalked += Math.hypot(x - beforeX, y - beforeY);
    if (trial && !trialFinished) {
      if (elapsed > 75) { trialFinished = true; trialResult = "Time is up. Reset the session to try again."; }
      else if (hits >= 10 && distanceWalked >= 250 && reloads > 0) {
        trialFinished = true;
        try {
          onComplete?.({ seconds: Math.floor(elapsed), accuracy: shots ? Math.round(hits / shots * 100) : 0 });
          trialResult = "Trial complete! Incubation and eligible companion XP awarded. Visit the nursery to hatch ready eggs or feed your companion.";
        } catch { trialResult = "Trial complete. Reward unavailable: already claimed today, insufficient hunger, or save failure."; }
      }
      guide.textContent = trialFinished ? trialResult : `Time ${Math.max(0, 75 - Math.floor(elapsed))}s · Hits ${Math.min(10, hits)}/10 · Movement ${Math.min(250, Math.floor(distanceWalked))}/250 · Reload ${Math.min(1, reloads)}/1`;
    }
    if ((held || keys.has("fire")) && !cooldown && !reload && rounds > 0) {
      const distance = Math.hypot(aimX - x, aimY - y) || 1;
      bullets.push({ x, y, dx: (aimX - x) / distance * 650, dy: (aimY - y) / distance * 650, t: 1.5 });
      rounds--; shots++; cooldown = .18;
    }
    targets[1].y = 190 + Math.sin(elapsed * 1.3) * 90;
    for (const target of targets) target.hit = Math.max(0, target.hit - dt);
    for (let i = bullets.length - 1; i >= 0; i--) {
      const bullet = bullets[i]; bullet.t -= dt;
      // Substeps keep small targets solid even on a slow browser frame.
      for (let step = 0; step < 4 && bullet.t > 0; step++) {
        bullet.x += bullet.dx * dt / 4; bullet.y += bullet.dy * dt / 4;
        if (blocks.some((b) => bullet.x > b.x && bullet.x < b.x + b.w && bullet.y > b.y && bullet.y < b.y + b.h)) bullet.t = 0;
        for (const target of targets) if (bullet.t > 0 && !target.hit && Math.hypot(bullet.x - target.x, bullet.y - target.y) < 18) {
          target.hit = .8; bullet.t = 0; hits++; break;
        }
      }
      if (bullet.t <= 0) bullets.splice(i, 1);
    }
    context.fillStyle = "#152c30"; context.fillRect(0, 0, 800, 380);
    if (course) {
      if (!collected) { context.fillStyle = "#64b67c"; context.fillRect(405, 300, 30, 30); }
      context.fillStyle = "#3f7b9b"; context.fillRect(690, 300, 80, 65);
      context.fillStyle = "#fff"; context.font = "14px sans-serif"; context.fillText("EXIT", 712, 338);
      if (step === 0 && distanceWalked >= 120) step++;
      else if (step === 1 && hits >= 3) step++;
      else if (step === 2 && reloads > 0 && !reload) step++;
      else if (step === 3 && Math.hypot(x - 420, y - 315) < 40 && keys.has("use")) { collected = true; step++; }
      else if (step === 4 && equipped) step++;
      else if (step === 5) {
        extractTime = x > 680 && y > 285 && keys.has("use") ? extractTime + dt : 0;
        if (extractTime >= 2) {
          step++;
          try { onComplete?.({ seconds: Math.floor(elapsed), accuracy: shots ? Math.round(hits / shots * 100) : 0 }); }
          catch { guide.textContent = "Course complete. The result could not be saved."; }
        }
      }
      if (guide.textContent !== lessons[step]) guide.textContent = lessons[step];
    }
    context.strokeStyle = "#284b4d";
    for (let grid = 0; grid < 800; grid += 40) { context.beginPath(); context.moveTo(grid, 0); context.lineTo(grid, 380); context.stroke(); }
    for (const b of blocks) { context.fillStyle = "#796d4a"; context.fillRect(b.x, b.y, b.w, b.h); }
    for (const target of targets) {
      context.beginPath(); context.arc(target.x, target.y, 18, 0, Math.PI * 2);
      context.fillStyle = target.hit ? "#294b40" : "#e2835d"; context.fill();
      if (!target.hit) { context.beginPath(); context.arc(target.x, target.y, 6, 0, Math.PI * 2); context.fillStyle = "#ffe5c3"; context.fill(); }
    }
    context.fillStyle = "#ffe99a";
    for (const bullet of bullets) context.fillRect(bullet.x - 2, bullet.y - 2, 4, 4);
    context.beginPath(); context.arc(x, y, 12, 0, Math.PI * 2); context.fillStyle = "#70b7cf"; context.fill();
    context.strokeStyle = "#fff"; context.beginPath(); context.moveTo(x, y); context.lineTo(x + (aimX - x) * .05, y + (aimY - y) * .05); context.stroke();
    status.textContent = `Hits ${hits} · Shots ${shots} · Accuracy ${shots ? Math.round(hits / shots * 100) : 0}% · ${reload ? "Reloading…" : `Magazine ${rounds}/8`} · ${Math.floor(elapsed)}s`;
    requestAnimationFrame(frame);
  }
  canvas.focus();
  requestAnimationFrame(frame);
}
