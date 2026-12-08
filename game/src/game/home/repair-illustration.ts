import type { SaveV1 } from "../contracts";
import { qs } from "../core/quests";
import "./repair-illustration.css";
export function repairIllustration(save: SaveV1, kind: "radio" | "launch") {
  const done = qs(save).done;
  const part = (key: string, art: string) => `<g data-repair-key="${key}" class="repair-piece ${done.includes(key)?"installed":"missing"}">${art}</g>`;
  const radio = `<rect x="70" y="45" width="180" height="100" rx="15" fill="#243e4c" stroke="#8ca8ad" stroke-width="3"/>` +
    part("sal_supplies",'<path d="M90 62h55v65H90z" fill="#bd9b62"/><path d="M99 75h37m-37 13h37m-37 13h37" stroke="#344b50" stroke-width="5"/>') +
    part("radio_static",'<path d="M200 45V18m-15 10 15-13 15 13m-30 100h30" stroke="#edcf85" stroke-width="5" fill="none"/>') +
    part("comms_parts",'<rect x="160" y="62" width="70" height="35" rx="5" fill="#9ed4ce"/><path d="m166 82 10-8 10 15 11-19 10 14 15-6" fill="none" stroke="#376575" stroke-width="3"/><circle cx="177" cy="120" r="10" fill="#e4c482"/>') +
    part("comms_restore",'<circle cx="220" cy="121" r="8" fill="#a7f6a0"/><path d="M260 62q20 20 0 40m12-49q30 29 0 58" stroke="#a7f6a0" stroke-width="4" fill="none"/>');
  const launch = `<path d="M30 103h260l-27 43H65z" fill="#28444d" stroke="#b2c2b3" stroke-width="3"/><path d="M25 157q25-13 50 0t50 0t50 0t50 0t50 0" fill="none" stroke="#72aebc" stroke-width="3"/>` +
    part("escape_survey",'<path d="M47 113h226l-18 24H71z" fill="#a99164"/>') +
    part("escape_engine",'<rect x="69" y="69" width="52" height="35" rx="6" fill="#aeb6b7"/><path d="M80 68v-9h27v9m-17 36v15h21" stroke="#e9cd7b" stroke-width="5" fill="none"/>') +
    part("escape_fuel",'<rect x="143" y="60" width="37" height="44" rx="5" fill="#bc8359"/><path d="M150 60v-9h20v9m-8 16v15m-6-8h12" stroke="#f4d9a1" stroke-width="4" fill="none"/>') +
    part("escape_navigation",'<path d="M205 103V53h37" stroke="#c2d4cc" stroke-width="5" fill="none"/><circle cx="238" cy="54" r="17" fill="#304b60" stroke="#e2c77e" stroke-width="3"/><path d="m238 43 6 16-13-1z" fill="#e2c77e"/>') +
    part("escape_ready",'<path d="M242 43V13l26 9-26 9" fill="#a5d8a3" stroke="#a5d8a3" stroke-width="3"/>');
  const ready=done.includes(kind==="radio"?"comms_restore":"escape_ready");
  return `<figure class="repair-illustration" data-repair-scene="${kind}"><svg viewBox="0 0 320 175" role="img" aria-label="${kind==="radio"?"Radio":"Escape launch"} assembly progress · ${ready?"Repaired":"Under repair"}">${kind==="radio"?radio:launch}</svg><figcaption>${ready?"✓ Repaired and ready":"◇ Ghosted parts still need delivery"} · Installed parts remain permanently.</figcaption></figure>`;
}
export function animateRepairDelivery(kind: "radio" | "launch", before: readonly string[], after: readonly string[]) {
  document.querySelectorAll<SVGElement>(`[data-repair-scene="${kind}"] [data-repair-key]`).forEach(piece=>{
    const key=piece.dataset.repairKey!;
    if(after.includes(key)&&!before.includes(key))piece.classList.add("just-installed");
  });
}
