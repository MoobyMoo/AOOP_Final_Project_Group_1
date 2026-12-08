type Point = { x: number; z: number };
type Navigation = { clear: (p: Point) => boolean; leg: (a: Point, b: Point) => boolean };
/** Small bounded A* for one companion, using actual scene collision checks for every leg. */
export function petRoute(from: Point, to: Point, nav: Navigation) {
  if (nav.leg(from, to)) return [to];
  const step = .5, nodes = [{ p: from, cost: 0, score: Math.hypot(to.x-from.x,to.z-from.z), parent: -1 }], open = [0], best = new Map<string, number>();
  for (let n = 0; open.length && n < 400; n++) {
    open.sort((a,b) => nodes[a].score-nodes[b].score);
    const index = open.shift()!, node = nodes[index];
    if (Math.hypot(node.p.x-to.x,node.p.z-to.z)<.8 && nav.leg(node.p,to)) {
      const route = [to]; let i = index; while (i>0) { route.unshift(nodes[i].p); i=nodes[i].parent; } return route;
    }
    for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const p = {x:node.p.x+dx*step,z:node.p.z+dz*step}, cost=node.cost+Math.hypot(dx,dz)*step;
      const key=`${Math.round((p.x-from.x)/step)},${Math.round((p.z-from.z)/step)}`;
      if (cost >= (best.get(key) ?? Infinity) || !nav.clear(p) || !nav.leg(node.p,p)) continue;
      best.set(key,cost); nodes.push({p,cost,score:cost+Math.hypot(to.x-p.x,to.z-p.z),parent:index});open.push(nodes.length-1);
    }
  }
  return [];
}
export function createPetFollower() {
  let route: Point[] = [], nextPlan=0, stuck=0;
  return (from: Point, hero: Point, yaw: number, dt: number, now: number, nav: Navigation) => {
    let goal = {x:hero.x-Math.sin(yaw)*1.2,z:hero.z-Math.cos(yaw)*1.2};
    if (!nav.clear(goal)) {
      const alternatives = Array.from({length:16},(_,i)=>({x:hero.x+Math.sin(i*Math.PI/8)*.8,z:hero.z+Math.cos(i*Math.PI/8)*.8}));
      const safe=alternatives.find(p=>nav.clear(p)); if(!safe) return { ...from, moving:false, warped:false };
      goal=safe;
    }
    const distance=Math.hypot(from.x-goal.x,from.z-goal.z);
    if (distance>18 || stuck>3 && distance>7) { route=[];stuck=0;return {...goal,moving:false,warped:true}; }
    if (distance<.2) { route=[];stuck=0;return {...from,moving:false,warped:false}; }
    if (nav.leg(from,goal)) route=[goal];
    else if(now>=nextPlan) { route=petRoute(from,goal,nav);nextPlan=now+.8; }
    while(route.length && Math.hypot(route[0].x-from.x,route[0].z-from.z)<.15)route.shift();
    const point=route[0];
    if (!point) { stuck+=dt;return {...from,moving:false,warped:false}; }
    const d=Math.hypot(point.x-from.x,point.z-from.z), k=Math.min(1,Math.max(0,dt)*(distance>4?6:3)/d);
    const next={x:from.x+(point.x-from.x)*k,z:from.z+(point.z-from.z)*k};
    if(!nav.clear(next)||!nav.leg(from,next)) { stuck+=dt;route=[];return {...from,moving:false,warped:false}; }
    stuck=0;return {...next,moving:true,warped:false};
  };
}
