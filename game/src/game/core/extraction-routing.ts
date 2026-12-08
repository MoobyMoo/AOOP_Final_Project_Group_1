type Point = {x:number;z:number};
export function chooseExtractionRoute<T extends Point>(from:Point,exits:readonly T[],plan:(to:T)=>Point[]) {
  return exits.flatMap(exit=>{
    const points=plan(exit),end=points.at(-1);
    if(!end||Math.hypot(end.x-exit.x,end.z-exit.z)>1.8)return [];
    let distance=0,previous=from;
    for(const p of points){distance+=Math.hypot(p.x-previous.x,p.z-previous.z);previous=p;}
    return [{exit,points,distance,direct:Math.hypot(exit.x-from.x,exit.z-from.z)}];
  }).sort((a,b)=>a.distance-b.distance)[0]??null;
}
