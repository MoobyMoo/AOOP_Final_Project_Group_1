import { G } from "../core/state";
import { sfx } from "../core/audio";
import { prefs } from "../core/prefs";
import "./combat-response.css";
let card: HTMLElement|null=null, hide: ReturnType<typeof setTimeout>|null=null, nextDodge=0;
export function combatResponse(kind:"dodge"|"armor"|"hit",amount=0) {
  const parent=document.querySelector(".ui-ref.h3");if(G.scene!=="raid"||!parent)return;
  if(kind==="dodge"&&performance.now()<nextDodge)return;
  if(kind==="dodge"){nextDodge=performance.now()+650;sfx("dash",.5);}
  if(!card?.isConnected){card=document.createElement("aside");card.setAttribute("role","status");parent.appendChild(card);}
  card.className=`combat-response ${kind}`;
  card.textContent=kind==="dodge"?"↝ DODGED":kind==="armor"?`⬡ ARMOR SOFTENED · −${amount} HP`:`♥ HIT · −${amount} HP`;
  if(!prefs.reduceMotion&&!matchMedia("(prefers-reduced-motion: reduce)").matches)card.animate([{opacity:0,transform:"translate(-50%,8px) scale(.9)"},{opacity:1,transform:"translate(-50%,0) scale(1)"}],{duration:180,easing:"ease-out"});
  if(hide)clearTimeout(hide);const node=card;hide=setTimeout(()=>node.remove(),850);
}
