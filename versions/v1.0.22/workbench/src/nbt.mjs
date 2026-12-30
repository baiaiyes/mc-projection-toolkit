import zlib from "node:zlib";
import { fail } from "./errors.mjs";

export const TAG = Object.freeze({
  END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6,
  BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12
});

class Reader {
  constructor(buf, littleEndian, limits) {
    this.buf = buf;
    this.offset = 0;
    this.le = littleEndian;
    this.limits = limits;
    this.nodes = 0;
  }
  need(n) {
    if (!Number.isSafeInteger(n) || n < 0 || this.offset + n > this.buf.length) fail("TRUNCATED_NBT", "NBT data ended unexpectedly");
  }
  u8() { this.need(1); return this.buf.readUInt8(this.offset++); }
  i8() { this.need(1); return this.buf.readInt8(this.offset++); }
  u16() { this.need(2); const v = this.le ? this.buf.readUInt16LE(this.offset) : this.buf.readUInt16BE(this.offset); this.offset += 2; return v; }
  i16() { this.need(2); const v = this.le ? this.buf.readInt16LE(this.offset) : this.buf.readInt16BE(this.offset); this.offset += 2; return v; }
  i32() { this.need(4); const v = this.le ? this.buf.readInt32LE(this.offset) : this.buf.readInt32BE(this.offset); this.offset += 4; return v; }
  i64() { this.need(8); const v = this.le ? this.buf.readBigInt64LE(this.offset) : this.buf.readBigInt64BE(this.offset); this.offset += 8; return v; }
  f32() { this.need(4); const v = this.le ? this.buf.readFloatLE(this.offset) : this.buf.readFloatBE(this.offset); this.offset += 4; return v; }
  f64() { this.need(8); const v = this.le ? this.buf.readDoubleLE(this.offset) : this.buf.readDoubleBE(this.offset); this.offset += 8; return v; }
  count(n, width = 1) {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.buf.length - this.offset || n * width > this.buf.length - this.offset) {
      fail("NBT_LIMIT", "NBT container length exceeds the remaining payload");
    }
    return n;
  }
  bump(n = 1) {
    this.nodes += n;
    if (this.nodes > this.limits.maxNbtNodes) fail("NBT_LIMIT", `NBT node count exceeds ${this.limits.maxNbtNodes}`);
  }
  payload(type, depth) {
    if (depth > this.limits.maxNbtDepth) fail("NBT_LIMIT", `NBT nesting exceeds ${this.limits.maxNbtDepth}`);
    this.bump();
    switch (type) {
      case TAG.BYTE: return this.i8();
      case TAG.SHORT: return this.i16();
      case TAG.INT: return this.i32();
      case TAG.LONG: return this.i64();
      case TAG.FLOAT: return this.f32();
      case TAG.DOUBLE: return this.f64();
      case TAG.BYTE_ARRAY: {
        const n = this.count(this.i32());
        const arr = Array.from(this.buf.subarray(this.offset, this.offset + n), (v) => (v << 24) >> 24);
        this.offset += n;
        return arr;
      }
      case TAG.STRING: {
        const n = this.u16();
        this.need(n);
        const s = this.buf.toString("utf8", this.offset, this.offset + n);
        this.offset += n;
        return s;
      }
      case TAG.LIST: {
        const elementType = this.u8();
        const n = this.i32();
        this.count(n);
        if (n > 0 && elementType === TAG.END) fail("BAD_NBT", "Non-empty LIST cannot contain END elements");
        const out = [];
        for (let i = 0; i < n; i++) out.push(this.payload(elementType, depth + 1));
        return out;
      }
      case TAG.COMPOUND: {
        const out = {};
        for (;;) {
          const childType = this.u8();
          if (childType === TAG.END) break;
          const name = this.payload(TAG.STRING, depth + 1);
          if (Object.prototype.hasOwnProperty.call(out, name)) {
            // Keep the last value but make the situation visible to format adapters.
            Object.defineProperty(out, "__duplicateKeys", { value: true, enumerable: false, configurable: true });
          }
          out[name] = this.payload(childType, depth + 1);
        }
        return out;
      }
      case TAG.INT_ARRAY: {
        const n = this.count(this.i32(), 4);
        if(this.le && n>262144){
          const view=this.buf.subarray(this.offset,this.offset+4*n);
          this.offset+=4*n;
          if(view.byteOffset%4===0)return new Int32Array(view.buffer,view.byteOffset,n);
          const out=new Int32Array(n);new Uint8Array(out.buffer).set(view);return out;
        }
        const out = new Array(n);
        for (let i = 0; i < n; i++) out[i] = this.i32();
        return out;
      }
      case TAG.LONG_ARRAY: {
        const n = this.count(this.i32(), 8);
        const out = new Array(n);
        for (let i = 0; i < n; i++) out[i] = this.i64();
        return out;
      }
      default: fail("BAD_NBT", `Unknown NBT tag ${type}`);
    }
  }
}

export function decodeNbt(buf, options = {}) {
  if (!Buffer.isBuffer(buf)) fail("BAD_NBT", "decodeNbt expects a Buffer");
  const limits = options.limits || { maxNbtDepth: 64, maxNbtNodes: 1000000 };
  const reader = new Reader(buf, !!options.littleEndian, limits);
  const rootType = reader.u8();
  if (rootType === TAG.END) fail("BAD_NBT", "NBT root is TAG_End");
  const rootName = reader.payload(TAG.STRING, 0);
  const value = reader.payload(rootType, 0);
  if (reader.offset !== buf.length) fail("TRAILING_NBT", `NBT has ${buf.length - reader.offset} trailing bytes`);
  return { type: rootType, name: rootName, value };
}

export function decompressNbtFile(buf, options = {}) {
  const maxUncompressed = options.maxUncompressedBytes || 64 * 1024 * 1024;
  if (!Buffer.isBuffer(buf)) fail("BAD_INPUT", "Expected file bytes");
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    try {
      return zlib.gunzipSync(buf, { maxOutputLength: maxUncompressed });
    } catch (err) {
      fail("BAD_GZIP", `Gzip decompression failed or exceeded ${maxUncompressed} bytes: ${err.message}`);
    }
  }
  if (buf.length > maxUncompressed) fail("INPUT_TOO_LARGE", `Uncompressed NBT exceeds ${maxUncompressed} bytes`);
  return buf;
}

// Explicit tag constructors used by tests and fixture generators.
export const N = Object.freeze({
  byte: (v) => ({ __t: TAG.BYTE, v }),
  short: (v) => ({ __t: TAG.SHORT, v }),
  int: (v) => ({ __t: TAG.INT, v }),
  long: (v) => ({ __t: TAG.LONG, v }),
  float: (v) => ({ __t: TAG.FLOAT, v }),
  double: (v) => ({ __t: TAG.DOUBLE, v }),
  string: (v) => ({ __t: TAG.STRING, v }),
  list: (elementType, values) => ({ __t: TAG.LIST, elementType, values }),
  compound: (values) => ({ __t: TAG.COMPOUND, values }),
  byteArray: (values) => ({ __t: TAG.BYTE_ARRAY, values }),
  intArray: (values) => ({ __t: TAG.INT_ARRAY, values }),
  longArray: (values) => ({ __t: TAG.LONG_ARRAY, values })
});

function inferTag(v) {
  if (v && typeof v === "object" && Number.isInteger(v.__t)) return v.__t;
  if (typeof v === "string") return TAG.STRING;
  if (typeof v === "boolean") return TAG.BYTE;
  if (typeof v === "bigint") return TAG.LONG;
  if (typeof v === "number") return Number.isInteger(v) ? TAG.INT : TAG.DOUBLE;
  if (Array.isArray(v)) return TAG.LIST;
  if (v && typeof v === "object") return TAG.COMPOUND;
  fail("BAD_NBT", "Cannot infer NBT tag type");
}

class Writer {
  constructor(littleEndian) { this.le = littleEndian; this.parts = []; }
  raw(n) { const b = Buffer.alloc(n); this.parts.push(b); return b; }
  u8(v) { const b = this.raw(1); b.writeUInt8(v & 255, 0); }
  i8(v) { const b = this.raw(1); b.writeInt8(v, 0); }
  u16(v) { const b = this.raw(2); this.le ? b.writeUInt16LE(v, 0) : b.writeUInt16BE(v, 0); }
  i16(v) { const b = this.raw(2); this.le ? b.writeInt16LE(v, 0) : b.writeInt16BE(v, 0); }
  i32(v) { const b = this.raw(4); this.le ? b.writeInt32LE(v, 0) : b.writeInt32BE(v, 0); }
  i64(v) { const b = this.raw(8); const x = typeof v === "bigint" ? v : BigInt(v); this.le ? b.writeBigInt64LE(x, 0) : b.writeBigInt64BE(x, 0); }
  f32(v) { const b = this.raw(4); this.le ? b.writeFloatLE(v, 0) : b.writeFloatBE(v, 0); }
  f64(v) { const b = this.raw(8); this.le ? b.writeDoubleLE(v, 0) : b.writeDoubleBE(v, 0); }
  string(v) { const b = Buffer.from(v, "utf8"); this.u16(b.length); this.parts.push(b); }
  payload(type, node) {
    const v = node && typeof node === "object" && Number.isInteger(node.__t) ? node.v ?? node.values ?? node.values : node;
    switch (type) {
      case TAG.BYTE: return this.i8(typeof v === "boolean" ? +v : v);
      case TAG.SHORT: return this.i16(v);
      case TAG.INT: return this.i32(v);
      case TAG.LONG: return this.i64(v);
      case TAG.FLOAT: return this.f32(v);
      case TAG.DOUBLE: return this.f64(v);
      case TAG.BYTE_ARRAY: { this.i32(v.length); if(Buffer.isBuffer(v))this.parts.push(v);else for (const x of v) this.i8(x); return; }
      case TAG.STRING: return this.string(v);
      case TAG.LIST: {
        this.u8(node.elementType);
        this.i32(v.length);
        for (const item of v) this.payload(node.elementType, item);
        return;
      }
      case TAG.COMPOUND: {
        for (const [key, child] of Object.entries(v)) {
          const t = inferTag(child);
          this.u8(t);
          this.string(key);
          this.payload(t, child);
        }
        this.u8(TAG.END);
        return;
      }
      case TAG.INT_ARRAY: { this.i32(v.length); if(this.le&&v instanceof Int32Array)this.parts.push(Buffer.from(v.buffer,v.byteOffset,v.byteLength));else for (const x of v) this.i32(x); return; }
      case TAG.LONG_ARRAY: { this.i32(v.length); for (const x of v) this.i64(x); return; }
      default: fail("BAD_NBT", `Cannot encode tag ${type}`);
    }
  }
}

export function encodeNbt(root, options = {}) {
  const type = root && Number.isInteger(root.__t) ? root.__t : inferTag(root);
  if (type !== TAG.COMPOUND) fail("BAD_NBT", "Root must be a compound");
  const writer = new Writer(!!options.littleEndian);
  writer.u8(type);
  writer.string(options.name || "");
  writer.payload(type, root);
  return Buffer.concat(writer.parts);
}
