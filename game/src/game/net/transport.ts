// A connection to the other player, in two delivery classes (research/coop/COOP_FEASIBILITY.md section 5): reliable
// and ordered for joins, shots, hits and leaving; unreliable and unordered for commands and snapshots, which the next
// one replaces. Ported from the netcode spike (t3/coop-netcode-spike b2cbb75, src/net/transport.ts and webrtc.ts): two
// negotiated data channels, so both peers create them before the offer and no in-band channel setup is needed.
export type Channel = "reliable" | "unreliable";
export interface Transport {
  readonly open: boolean;
  readonly traffic: TrafficCount;
  onMessage: (channel: Channel, bytes: Uint8Array) => void;
  onClose: () => void;
  /** queue a message; false when closed or backed up (the caller drops a snapshot, never a reliable event) */
  send(channel: Channel, bytes: Uint8Array): boolean;
  close(): void;
}
/** bytes and packets this side has sent and received (the bandwidth numbers in research/coop/PROTO.md) */
export type TrafficCount = { sentBytes: number; sentPackets: number; recvBytes: number; recvPackets: number };
export const newTraffic = (): TrafficCount => ({ sentBytes: 0, sentPackets: 0, recvBytes: 0, recvPackets: 0 });

/** the reliable channel holds at most this much queued before the game stops adding (WebRTC's bufferedAmount) */
const HIGH_WATER = 256 * 1024;
/** one message at most this big: Chrome's SCTP takes up to 256 KB, but a snapshot is kept near one packet anyway */
const MAX_BYTES = 64 * 1024;

export class WebRtcTransport implements Transport {
  onMessage: Transport["onMessage"] = () => {};
  onClose = () => {};
  readonly traffic = newTraffic();
  private closed = false;
  private readonly reliable: RTCDataChannel;
  private readonly unreliable: RTCDataChannel;
  constructor(private readonly peer: RTCPeerConnection) {
    this.reliable = peer.createDataChannel("bv-reliable-v1", { negotiated: true, id: 0, ordered: true });
    this.unreliable = peer.createDataChannel("bv-state-v1", {
      negotiated: true,
      id: 1,
      ordered: false,
      maxRetransmits: 0,
    });
    this.attach(this.reliable, "reliable");
    this.attach(this.unreliable, "unreliable");
    peer.addEventListener("connectionstatechange", () => {
      if (peer.connectionState === "failed" || peer.connectionState === "closed") this.close();
    });
  }
  private attach(channel: RTCDataChannel, kind: Channel) {
    channel.binaryType = "arraybuffer";
    channel.addEventListener("message", (event) => {
      if (!(event.data instanceof ArrayBuffer) || event.data.byteLength > MAX_BYTES) return;
      this.traffic.recvBytes += event.data.byteLength;
      this.traffic.recvPackets++;
      this.onMessage(kind, new Uint8Array(event.data));
    });
    channel.addEventListener("close", () => this.close());
  }
  get open() {
    return !this.closed && this.reliable.readyState === "open" && this.unreliable.readyState === "open";
  }
  send(channel: Channel, bytes: Uint8Array): boolean {
    if (!this.open || bytes.length > MAX_BYTES) return false;
    const target = channel === "reliable" ? this.reliable : this.unreliable;
    if (channel === "unreliable" && target.bufferedAmount > HIGH_WATER / 4) return false;
    try {
      target.send(bytes as Uint8Array<ArrayBuffer>);
    } catch {
      return false;
    }
    this.traffic.sentBytes += bytes.length;
    this.traffic.sentPackets++;
    return true;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.reliable.close();
    this.unreliable.close();
    this.peer.close();
    this.onClose();
  }
}
