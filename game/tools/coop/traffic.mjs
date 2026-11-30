export function logTraffic({ seconds, raidStart, raidEnd, hd, gd, netsim }) {
  const raidSecs = (raidEnd.t - raidStart.t) / 1000;
  /** KiB/s one side sent during the raid (application payload; DTLS, SCTP, UDP and IP headers come on top) */
  const rate = (side) =>
    raidEnd[side] && raidStart[side]
      ? +((raidEnd[side].sentBytes - raidStart[side].sentBytes) / 1024 / raidSecs).toFixed(2)
      : null;
  const pps = (side) =>
    raidEnd[side] ? +((raidEnd[side].sentPackets - raidStart[side].sentPackets) / raidSecs).toFixed(1) : null;
  const g = gd.guest;
  const numbers = {
    netsim: netsim ?? "none",
    seconds: Math.round(seconds),
    corrections: g.corrections,
    rubberBands: g.rubberBands,
    checks: g.checks,
    meanErr: +(g.errSum / Math.max(1, g.checks)).toFixed(4),
    maxErr: +g.errMax.toFixed(3),
    replays: g.replays,
    snapshots: g.snapshots,
    hostMissedCommands: hd.host.missed,
    hostCatchUps: hd.host.caughtUp,
    unknownEnemies: g.unknownEnemies,
    rosterUnmatched: g.rosterUnmatched,
    raidSeconds: Math.round(raidSecs),
    hostToGuestKiBs: rate("host"),
    guestToHostKiBs: rate("guest"),
    hostPacketsPerS: pps("host"),
    guestPacketsPerS: pps("guest"),
  };
  console.log("NUMBERS " + JSON.stringify(numbers));
}
