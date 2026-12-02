// Finding the other player (research/coop/PROTO.md "Host and join"): the host opens a room on the signalling mailbox
// (tools/net/signal-core.mjs) and shows its code; the guest posts hello into it; the host answers with a WebRTC offer,
// the guest with an answer, and both trickle their ICE candidates through the mailbox until the data channels open.
// After that the mailbox is idle: the game talks peer to peer (transport.ts).
import { WebRtcTransport, type Transport } from "./transport";
import { ConditionedTransport, parseNetsim } from "./conditioner";
import { socialServer } from "./social-api";

const QS = new URLSearchParams(location.search);
/** the mailbox: ?signal=<origin> (tools/net/signal-server.mjs), else this page's own server (vite.config.ts) */
const signalAddress = () => `${(QS.get("signal") ?? (socialServer() || location.origin)).replace(/\/$/, "")}/signal`;
const POLL_MS = 250;
const CONNECT_MS = 30000;
/** a public STUN server finds the address a home router shows the internet (free, no account). Not on a local or
 *  test origin: there the peers reach each other directly, and a test must never wait on the internet */
const LOCAL = /^(localhost|127\.|bv\.|192\.168\.|10\.|lab-pc)/.test(location.hostname);
const ICE: RTCIceServer[] = LOCAL ? [] : [{ urls: "stun:stun.l.google.com:19302" }];

type Side = "host" | "guest";
/** the last steps of connecting, with their time (the crew strip's error and the co-op test print it) */
export const connectTrace: string[] = [];
function trace(step: string) {
  connectTrace.push(`${(performance.now() / 1000).toFixed(1)}s ${step}`);
  if (connectTrace.length > 40) connectTrace.shift();
}
type Signal = { t: "hello" } | { t: "sdp"; sdp: RTCSessionDescriptionInit } | { t: "ice"; c: RTCIceCandidateInit };

async function call(path: string, init?: RequestInit) {
  const res = await fetch(signalAddress() + path, init);
  if (!res.ok) throw new Error(res.status === 404 ? "No game with that code" : `signalling ${res.status}`);
  return res.json();
}
class Mailbox {
  private next = 0;
  constructor(
    readonly code: string,
    private readonly me: Side,
  ) {}
  send(msg: Signal) {
    const to = this.me === "host" ? "guest" : "host";
    return call(`/room/${this.code}/send?to=${to}`, { method: "POST", body: JSON.stringify(msg) });
  }
  async poll(): Promise<Signal[]> {
    const r = (await call(`/room/${this.code}/recv?as=${this.me}&after=${this.next}`)) as {
      msgs: Signal[];
      next: number;
    };
    this.next = r.next;
    return r.msgs;
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** a code: six letters and digits, no 0/O or 1/I */
export const validCode = (code: string) => /^[A-Z2-9]{6}$/.test(code);
/** open a room; onCode shows its code; resolves with the connection once a guest has joined */
export async function hostGame(onCode: (code: string) => void, stop: AbortSignal): Promise<Transport> {
  const { code } = (await call("/room", { method: "POST" })) as { code: string };
  onCode(code);
  trace(`room ${code}`);
  const box = new Mailbox(code, "host");
  for (;;) {
    if (stop.aborted) throw new Error("stopped");
    if ((await box.poll()).some((m) => m.t === "hello")) break;
    await sleep(POLL_MS);
  }
  trace("hello in");
  return negotiate(box, true, stop);
}
/** join the room with this code; resolves with the connection to its host */
export async function joinGame(code: string, stop: AbortSignal): Promise<Transport> {
  const box = new Mailbox(code, "guest");
  await box.send({ t: "hello" });
  trace("hello out");
  return negotiate(box, false, stop);
}
async function negotiate(box: Mailbox, offerer: boolean, stop: AbortSignal): Promise<Transport> {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const transport = new WebRtcTransport(pc);
  const early: RTCIceCandidateInit[] = [];
  pc.onicecandidate = (e) => {
    trace(e.candidate ? `ice out ${e.candidate.type ?? ""}` : "ice gathered");
    if (e.candidate) void box.send({ t: "ice", c: e.candidate.toJSON() }).catch(() => trace("ice send failed"));
  };
  pc.onconnectionstatechange = () => trace(`peer ${pc.connectionState}`);
  pc.oniceconnectionstatechange = () => trace(`ice ${pc.iceConnectionState}`);
  if (offerer) {
    await pc.setLocalDescription(await pc.createOffer());
    await box.send({ t: "sdp", sdp: pc.localDescription!.toJSON() });
    trace("offer out");
  }
  const until = performance.now() + CONNECT_MS;
  try {
    while (!transport.open) {
      if (stop.aborted) throw new Error("stopped");
      if (performance.now() > until) throw new Error("Could not reach the other player");
      for (const m of await box.poll()) {
        if (m.t === "sdp") {
          trace(`${m.sdp.type} in`);
          await pc.setRemoteDescription(m.sdp);
          if (!offerer) {
            await pc.setLocalDescription(await pc.createAnswer());
            await box.send({ t: "sdp", sdp: pc.localDescription!.toJSON() });
            trace("answer out");
          }
          for (const c of early.splice(0)) await pc.addIceCandidate(c);
        } else if (m.t === "ice") {
          trace("ice in");
          if (pc.remoteDescription) await pc.addIceCandidate(m.c);
          else early.push(m.c);
        }
      }
      await sleep(transport.open ? 0 : POLL_MS / 2);
    }
  } catch (e) {
    trace(`failed: ${String(e)}`);
    transport.close();
    throw e;
  }
  trace("open");
  const link = parseNetsim(QS.get("netsim"));
  return link ? new ConditionedTransport(transport, link) : transport;
}
