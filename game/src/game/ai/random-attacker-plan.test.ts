import { explorationPressure, attackerDelay, attackerPointSeparated, attackerRecoveryRemaining, attackerWaveSize, ATTACKER_RULES, MAX_ROAMING_ATTACKERS } from "./random-attacker-plan";
const assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
for (const difficulty of ["easy", "normal", "hard"] as const) {
  for (const roll of [0, .25, .5, .999999]) {
    const rules = ATTACKER_RULES[difficulty], first = attackerDelay(difficulty, () => roll, true), next = attackerDelay(difficulty, () => roll);
    assert(first >= rules.first[0] && first <= rules.first[1] && next >= rules.interval[0] && next <= rules.interval[1], "Wave timing must vary within the difficulty range");
    const size = attackerWaveSize(difficulty, () => roll, 0, 0);
    assert(size >= rules.count[0] && size <= rules.count[1], "Each difficulty needs an actual bounded attacking group");
    assert(attackerWaveSize(difficulty, () => roll, rules.alive, 0) === 0, "Living attackers must cap further waves");
    assert(attackerWaveSize(difficulty, () => roll, 0, MAX_ROAMING_ATTACKERS) === 0, "Long raids must cap total extra enemies");
    assert(attackerWaveSize(difficulty, () => roll, 0, MAX_ROAMING_ATTACKERS - 1) === 1, "A final wave cannot exceed its remaining budget");
  }
}
assert(!attackerPointSeparated({ x: 10, z: 0 }, [{ x: 0, z: 0 }], []), "Attackers cannot appear beside a player");
assert(!attackerPointSeparated({ x: 24, z: 0 }, [{ x: 0, z: 0 }], [{ x: 25, z: 0 }]), "Members cannot spawn on top of one another");
assert(attackerPointSeparated({ x: 24, z: 0 }, [{ x: 0, z: 0 }], []), "A separated spawn candidate should remain valid");
console.log("PASS random attackers: varied timings and groups, difficulty scaling, living and total caps, player separation");
assert(attackerRecoveryRemaining(100, 95) === 13 && attackerRecoveryRemaining(120, 95) === 0, "A fight must leave an eighteen-second recovery window, then permit reinforcements");
assert(attackerDelay("normal", () => .5, false, 600) < attackerDelay("normal", () => .5, false, 300), "Longer exploration must gradually increase pressure");
assert(attackerDelay("normal", () => .5, true, 600) === attackerDelay("normal", () => .5, true), "Pressure must not remove the initial preparation window");
assert(explorationPressure(299).level === 1 && explorationPressure(300).level === 2 && explorationPressure(600).level === 3, "Pressure tiers share exact HUD and spawning boundaries");
assert(attackerWaveSize("normal", () => 0, 0, 0, 600) === 3, "High pressure adds one attacker");
assert(attackerWaveSize("normal", () => 0, 5, 23, 600) === 1, "High pressure preserves both safety caps");
