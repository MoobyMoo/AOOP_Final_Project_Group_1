import { petRoute, createPetFollower } from "./pet-follow";
const assert=(v:unknown,s:string)=>{if(!v)throw Error(s);};
const clear=(p:{x:number;z:number})=>!(p.x>1&&p.x<2&&Math.abs(p.z)<1);
const leg=(a:{x:number;z:number},b:{x:number;z:number})=>Array.from({length:21},(_,i)=>clear({x:a.x+(b.x-a.x)*i/20,z:a.z+(b.z-a.z)*i/20})).every(Boolean);
const route=petRoute({x:0,z:0},{x:3,z:0},{clear,leg});
assert(route.length>1&&route.some(p=>Math.abs(p.z)>=1),"route goes around a solid obstacle");
let p={x:0,z:0};const follow=createPetFollower();
for(let i=0;i<100;i++){const next=follow(p,{x:3,z:1.2},0,.1,i*.1,{clear,leg});assert(clear(next)&&leg(p,next),"every follow step clears collision");p=next;}
assert(Math.hypot(p.x-3,p.z)<.3,"pet eventually reaches the owner after routing around cover");
const caught=follow({x:-30,z:0},{x:3,z:1.2},0,.1,12,{clear,leg});assert(caught.warped&&clear(caught),"distant catch-up only relocates to a safe point");
console.log("PASS pet obstacle routing, collision-safe steps and distant catch-up");
