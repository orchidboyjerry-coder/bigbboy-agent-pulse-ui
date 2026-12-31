import { pulseWasm, type Kernel } from "../generated/pulse";

// A single instance belongs to this plugin module, never to an account or a
// particular task. No file handles, tokens, sessions or graph objects in Wasm.
let instance: Kernel | undefined;
let pending: Promise<boolean> | undefined;
let generation = 0;
let doubles: Float64Array | undefined;
let integers: Uint32Array | undefined;
let units: Uint16Array | undefined;
let bytes: Uint8Array | undefined;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function image() {
  if (typeof Buffer !== "undefined") return Buffer.from(pulseWasm, "base64");
  const raw = atob(pulseWasm), code = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++)code[i] = raw.charCodeAt(i);
  return code;
}

function bind(module: WebAssembly.Module) {
  const wasm = new WebAssembly.Instance(module).exports as unknown as Kernel;
  instance = wasm;
  return wasm;
}

export function loadKernel(): Promise<boolean> {
  if (pending) return pending;
  const epoch = generation;
  pending = (async () => {
    if (!instance) {
      const compiled = await WebAssembly.compile(image());
      if (epoch !== generation) return false;
      if (!instance) bind(compiled);
    }
    if (plan<number>("abi", null) !== 7) throw new Error("Pulse Wasm ABI");
    return true;
  })();
  return pending;
}

export function kernel(): Kernel {
  return instance || bind(new WebAssembly.Module(image()));
}

export function releaseKernel() {
  generation++;
  pending = undefined;
  instance = undefined;
  doubles = integers = units = bytes = undefined;
}

// Borrowed arrays may only be used within a synchronous batch. Grow each
// scratch buffer geometrically. A memory.grow detaches all prior JS views.
function size(n: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > 0x1fffffff) throw new RangeError("Pulse batch size");
  return n > 65536 ? Math.ceil(n / 16384) * 16384 : n <= 128 ? 128 : 2 ** Math.ceil(Math.log2(n));
}
export function floats(n: number) {
  if (!doubles || doubles.length < n || !doubles.byteLength) {
    const wasm = kernel(), length = size(n), addr = wasm.numbers(length);
    doubles = new Float64Array(wasm.memory.buffer, addr, length);
  }
  return doubles;
}
export function words(n: number) {
  if (!integers || integers.length < n || !integers.byteLength) {
    const wasm = kernel(), length = size(n), addr = wasm.integers(length);
    integers = new Uint32Array(wasm.memory.buffer, addr, length);
  }
  return integers;
}
// A kernel may resize the integer vector itself without memory.grow.
// Refresh its pointer even when the old ArrayBuffer hasn't been detached.
export function wordResult(n: number) {
  const wasm=kernel(), ptr=wasm.integers(n);
  integers=new Uint32Array(wasm.memory.buffer,ptr,n);
  return integers;
}
export function textBuffer(n: number) {
  if (!units || units.length < n || !units.byteLength) {
    const wasm = kernel(), length = size(n), addr = wasm.units(length);
    units = new Uint16Array(wasm.memory.buffer, addr, length);
  }
  return units;
}
// Only for generated labels and bounded samples. Source text, paths and
// editor offsets always keep their full original UTF-16 representation.
export function textPrefix(value: string, limit: number, graphemes = false): string {
  if (value.length <= limit) return value;
  if (graphemes) {
    const Segmenter = (Intl as typeof Intl & { Segmenter?: new () => {
      segment(s: string): { containing(i: number): {index: number} }
    }}).Segmenter;
    if (Segmenter) return value.slice(0, new Segmenter().segment(value).containing(limit).index);
  }
  const next = value.charCodeAt(limit);
  return value.slice(0, next >= 0xdc00 && next <= 0xdfff ? limit - 1 : limit);
}

export function putText(text: string, other = "") {
  const n = text.length + other.length;
  const view = textBuffer(n);
  if (n > 2048 && typeof Buffer !== "undefined") {
    const dest = Buffer.from(view.buffer, view.byteOffset, 2 * n);
    dest.write(text, 0, "utf16le");
    if (other) dest.write(other, text.length * 2, "utf16le");
  } else {
    for (let i = 0; i < text.length; i++)view[i] = text.charCodeAt(i);
    for (let i = 0; i < other.length; i++)view[text.length + i] = other.charCodeAt(i);
  }
  return view;
}
export function eraseText(n: number) {
  textBuffer(n).fill(0, 0, n);
}

export function byteBuffer(n: number) {
  if (!bytes || bytes.length < n || !bytes.byteLength) {
    const wasm = kernel(), length = size(n), ptr = wasm.bytes(length);
    bytes = new Uint8Array(wasm.memory.buffer, ptr, length);
  }
  return bytes;
}

// Structured calls are for coarse, non-frame work. Hot loops use packed
// numbers or UTF-16 above, retaining JS code-unit offsets even for lone halves.
export function plan<T>(op: string, args: unknown): T {
  const wasm = kernel(), payload = JSON.stringify([op, args]);
  const max = payload.length > 2048 && typeof Buffer !== "undefined" ?
    Buffer.byteLength(payload, "utf8") : 3 * payload.length;
  const written = encoder.encodeInto(payload, byteBuffer(max)).written;
  const count = wasm.compute(written);
  if (!count) throw new Error("Pulse kernel: " + op);
  const start = wasm.result(), out = new Uint8Array(wasm.memory.buffer, start, count);
  try { return JSON.parse(decoder.decode(out)) as T; }
  finally { out.fill(0) }
}

/** Return a permutation of native objects. String order uses UTF-16, not
 * locale collation. No path, title or message text is retained by the kernel. */
export function ranked<T>(list: T[], key: (v: T) => string, value: (v: T) => number,
  group?: (v: T) => number, dedupe = false, limit = list.length): T[] {
  if (!list.length) return [];
  const keys = list.map(key);
  const order = new Map([...new Set(keys)].sort().map((k, i) => [k, i]));
  const v = floats(list.length * 3);
  for (let i = 0; i < list.length; i++) {
    v[i * 3] = group ? group(list[i]) : 0;
    v[i * 3 + 1] = value(list[i]);
    v[i * 3 + 2] = order.get(keys[i])!;
  }
  const n = kernel().ranked(list.length, +dedupe, limit < 0 ? Math.max(0, list.length + limit) : Math.min(limit, list.length));
  const r = floats(list.length * 3);
  return Array.from({ length: n }, (_, i) => list[r[i]]);
}

/** Return byte boundaries, leaving decoding and native buffers with Node. */
export function lineWindow(data: Uint8Array, skipping = false, carry = 0, max = 0xffffffff) {
  words(3);
  byteBuffer(data.byteLength).set(data);
  kernel().lines(data.byteLength, +skipping, carry, max);
  const v = words(3);
  return { start: v[0], end: v[1], skip: !!v[2] };
}
