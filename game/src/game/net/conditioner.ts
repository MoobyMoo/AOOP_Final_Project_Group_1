// A bad network on demand (?netsim=RTT,LOSS: e.g. 150,5 = 150 ms round trip, 5% loss). It wraps the real transport and
// holds each outgoing message for half the round trip plus jitter; an unreliable message is lost at the given rate,
// a reliable one is resent after another round trip (so it arrives late, still in order). Each side conditions what it
// sends, so the two directions add up to the round trip. The latency, jitter and loss model is the netcode spike's
// loopback (t3/coop-netcode-spike b2cbb75, src/net/loopback.ts) on the real clock instead of a manual one.
import type { Channel, Transport } from "./transport";

export type LinkConditions = { rttMs: number; jitterMs: number; loss: number; seed: number };
/** ?netsim=150,5 -> 150 ms RTT, +-30 ms jitter (the spike's loss-60 profile), 5% loss; null when absent */
export function parseNetsim(v: string | null): LinkConditions | null {
  if (!v) return null;
  const [rtt, loss] = v.split(",").map(Number);
  if (!Number.isFinite(rtt) || rtt < 0) return null;
  return { rttMs: rtt, jitterMs: Math.min(30, rtt / 5), loss: Number.isFinite(loss) ? loss / 100 : 0, seed: 4242 };
}
export class ConditionedTransport implements Transport {
  onMessage: Transport["onMessage"] = () => {};
  onClose = () => {};
  /** messages this side dropped or resent */
  dropped = 0;
  resent = 0;
  private seed: number;
  private lastReliableAt = 0;
  constructor(
    private readonly inner: Transport,
    private readonly link: LinkConditions,
  ) {
    this.seed = link.seed >>> 0;
    inner.onMessage = (channel, bytes) => this.onMessage(channel, bytes);
    inner.onClose = () => this.onClose();
  }
  /** the spike's LCG: the same losses every run of a test */
  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }
  get open() {
    return this.inner.open;
  }
  get traffic() {
    return this.inner.traffic;
  }
  send(channel: Channel, bytes: Uint8Array): boolean {
    if (!this.inner.open) return false;
    const oneWay = this.link.rttMs / 2 + (this.random() * 2 - 1) * this.link.jitterMs;
    let delay = Math.max(0, oneWay);
    if (this.random() < this.link.loss) {
      if (channel === "unreliable") {
        this.dropped++;
        return true;
      }
      this.resent++;
      delay += Math.max(20, this.link.rttMs);
    }
    if (channel === "reliable") {
      // ordered: never overtake an earlier reliable message
      const at = Math.max(performance.now() + delay, this.lastReliableAt);
      this.lastReliableAt = at;
      delay = at - performance.now();
    }
    setTimeout(() => this.inner.send(channel, bytes), delay);
    return true;
  }
  close() {
    this.inner.close();
  }
}
