import { frameDeadlineError } from "./botclock.mjs";

export const preparedSeeds = [3, ...Array.from({ length: 15 }, (_, index) => index + 5)];
export const matrix = [
  { greed: 0.3, seed: 1, raids: 4 },
  { greed: 0.5, seed: 2, raids: 4 },
  { greed: 0.8, seed: 3, raids: 6, bossRoute: "prepared" },
  { greed: 0.8, seed: 4, raids: 4, bossRoute: "unprepared" },
  ...preparedSeeds.slice(1).map((seed) => ({ greed: 0.8, seed, raids: 6, bossRoute: "prepared" })),
];

export const campaignFile = ({ greed, seed }) => `g${greed}-s${seed}.json`;
const preparedClear = (row) => row.bossState?.down && row.bossState.escortsDown === 2;

// A stalled campaign can lose its remaining scheduled raids at the hard raid ceiling.
export function hitRaidCeiling(campaign) {
  return (
    !campaign.complete &&
    campaign.failure?.startsWith("Error: Game failure:") &&
    campaign.current?.t > 900 &&
    campaign.monitor?.softlocks.length > 0
  );
}

export function hitFrameDeadline(campaign) {
  return (
    !campaign.complete && campaign.failure === `Error: ${frameDeadlineError}` && campaign.current?.scene === "raid"
  );
}

export function incompleteCampaign(campaign) {
  return hitRaidCeiling(campaign) || hitFrameDeadline(campaign);
}

// The save carries between raids, so a whole campaign is the independent unit.
// 16 equal-size campaigns cap a single seed's influence at 6.25 percentage points.
export function preparedRate(campaigns) {
  const counts = campaigns.map(({ seed, attempts, engagements }) => ({
    seed,
    attempts,
    clears: engagements.filter(preparedClear).length,
  }));
  const attempts = counts.reduce((sum, count) => sum + count.attempts, 0);
  const clears = counts.reduce((sum, count) => sum + count.clears, 0);
  const rate = clears / attempts;
  const rates = counts.map((count) => count.clears / count.attempts);
  const variance = rates.reduce((sum, value) => sum + (value - rate) ** 2, 0) / (rates.length - 1);
  const margin = 2.13145 * Math.sqrt(variance / rates.length); // t(15), two-sided 95%
  const leaveOneOut = counts.map((count) => (clears - count.clears) / (attempts - count.attempts));
  return {
    counts,
    clears,
    attempts,
    rate,
    interval: [Math.max(0, rate - margin), Math.min(1, rate + margin)],
    withoutOne: [Math.min(...leaveOneOut), Math.max(...leaveOneOut)],
  };
}
