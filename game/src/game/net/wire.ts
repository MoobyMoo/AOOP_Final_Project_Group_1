// Little-endian binary messages for co-op (research/coop/PROTO.md "Wire"). A Writer grows as it is filled and is reused
// between messages (no allocation per snapshot but the sent copy); a Reader throws on a short or malformed message, so
// one bad packet is dropped instead of poisoning the game. Ported from the netcode spike's binary.ts (t3/coop-netcode-
// spike b2cbb75), with floats and a growable buffer added.
const MAX_MESSAGE = 65535;

export class Writer {
  private bytes = new Uint8Array(256);
  private view = new DataView(this.bytes.buffer);
  private at = 0;
  reset(): this {
    this.at = 0;
    return this;
  }
  get length() {
    return this.at;
  }
  private room(n: number) {
    if (this.at + n <= this.bytes.length) return;
    if (this.at + n > MAX_MESSAGE) throw new Error("message too large");
    const next = new Uint8Array(Math.min(MAX_MESSAGE, Math.max(this.bytes.length * 2, this.at + n)));
    next.set(this.bytes);
    this.bytes = next;
    this.view = new DataView(next.buffer);
  }
  u8(v: number) {
    this.room(1);
    this.view.setUint8(this.at, v);
    this.at += 1;
    return this;
  }
  i8(v: number) {
    this.room(1);
    this.view.setInt8(this.at, Math.max(-128, Math.min(127, Math.round(v))));
    this.at += 1;
    return this;
  }
  u16(v: number) {
    this.room(2);
    this.view.setUint16(this.at, Math.max(0, Math.min(65535, Math.round(v))), true);
    this.at += 2;
    return this;
  }
  i16(v: number) {
    this.room(2);
    this.view.setInt16(this.at, Math.max(-32768, Math.min(32767, Math.round(v))), true);
    this.at += 2;
    return this;
  }
  u32(v: number) {
    this.room(4);
    this.view.setUint32(this.at, v >>> 0, true);
    this.at += 4;
    return this;
  }
  f32(v: number) {
    this.room(4);
    this.view.setFloat32(this.at, v, true);
    this.at += 4;
    return this;
  }
  /** a short string (UTF-8, at most 255 bytes) */
  str(s: string) {
    const b = new TextEncoder().encode(s).subarray(0, 255);
    this.u8(b.length);
    this.room(b.length);
    this.bytes.set(b, this.at);
    this.at += b.length;
    return this;
  }
  /** a copy of what was written (the transport keeps it) */
  finish(): Uint8Array {
    return this.bytes.slice(0, this.at);
  }
}

export class Reader {
  private readonly view: DataView;
  private at = 0;
  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  private need(n: number) {
    if (this.at + n > this.view.byteLength) throw new Error("truncated message");
  }
  get left() {
    return this.view.byteLength - this.at;
  }
  u8() {
    this.need(1);
    return this.view.getUint8(this.at++);
  }
  i8() {
    this.need(1);
    return this.view.getInt8(this.at++);
  }
  u16() {
    this.need(2);
    const v = this.view.getUint16(this.at, true);
    this.at += 2;
    return v;
  }
  i16() {
    this.need(2);
    const v = this.view.getInt16(this.at, true);
    this.at += 2;
    return v;
  }
  u32() {
    this.need(4);
    const v = this.view.getUint32(this.at, true);
    this.at += 4;
    return v;
  }
  f32() {
    this.need(4);
    const v = this.view.getFloat32(this.at, true);
    this.at += 4;
    if (!Number.isFinite(v)) throw new Error("bad number");
    return v;
  }
  str() {
    const n = this.u8();
    this.need(n);
    const s = new TextDecoder().decode(this.bytes.subarray(this.at, this.at + n));
    this.at += n;
    return s;
  }
  done() {
    if (this.at !== this.view.byteLength) throw new Error("trailing bytes");
  }
}
