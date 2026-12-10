import { beginWorldClock,nextWorldTransition,worldClock } from "./world-clock";
const check=(ok:boolean)=>{if(!ok)throw Error("World transition boundary failed");};
beginWorldClock(419,true);check(nextWorldTransition().next==="Nightfall"&&nextWorldTransition().seconds===1);
beginWorldClock(420,true);check(nextWorldTransition().next==="Dawn"&&nextWorldTransition().seconds===180);
worldClock.speed=40;check(nextWorldTransition().seconds===5);
beginWorldClock(600,true);check(nextWorldTransition().seconds===420);
console.log("PASS day night cycle and accelerated sleep deadlines");
