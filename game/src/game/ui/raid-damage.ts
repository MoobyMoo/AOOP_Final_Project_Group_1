import { esc } from "../story/dialogue";
export function raidDamageHtml(damage?: { source: string; amount: number }[], cause?: string) {
  if (!damage?.length && !cause) return "";
  const total = damage?.reduce((n, row) => n + row.amount, 0) ?? 0;
  const main = damage?.[0];
  const tip = /sea|drown|swamp/.test(cause ?? "") ? "Turn back toward safe ground before breath or stamina runs out." :
    /slam|swipe|charge|cutlass/.test(main?.source ?? "") ? "Dodge away when the attack cue fills, then move beyond melee reach before healing." :
    "Break the attacker's line of sight behind solid cover before healing or starting extraction.";
  return `<section class="raid-damage-review"><h4>◈ Failure review</h4>${cause ? `<p>Final damage source: <b>${esc(cause.replaceAll("_", " "))}</b></p>` : ""}` +
    (main ? `<p>Main damage source: <b>${esc(main.source)}</b> · ${main.amount} HP (${Math.round(main.amount / Math.max(1,total) * 100)}%)</p><ul>${damage!.slice(0,3).map(r => `<li>${esc(r.source)} · ${r.amount} HP</li>`).join("")}</ul>` : "") +
    `<p><b>Try next time:</b> ${tip}</p></section>`;
}
