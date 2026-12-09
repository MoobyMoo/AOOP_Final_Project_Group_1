import { challengeDay, dailyResetAt } from "./daily-challenges";
const check = (ok: boolean) => { if(!ok) throw Error("Taipei daily reset boundary failed"); };
check(challengeDay(new Date("2026-12-09T15:59:59Z")) === "2026-12-09");
check(challengeDay(new Date("2026-12-09T16:00:00Z")) === "2026-12-10");
check(dailyResetAt(new Date("2026-12-09T12:00:00Z")) === Date.parse("2026-12-09T16:00:00Z"));
check(challengeDay(new Date(NaN)) === "");
console.log("PASS Taipei daily reset boundary, deadline and invalid old timestamps");
