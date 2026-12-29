import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { TAG, N, encodeNbt, decodeNbt, decompressNbtFile } from "../src/nbt.mjs";

function sample() {
  return N.compound({
    byte: N.byte(-5), short: N.short(1234), int: N.int(-900001), long: N.long(1234567890123n),
    float: N.float(1.5), double: N.double(3.25), str: "héllo",
    ba: N.byteArray([-128, -1, 0, 127]), ia: N.intArray([1, -2, 300000]),
    la: N.longArray([1n, -9223372036854775808n]), end: N.list(TAG.END, []),
    list: N.list(TAG.STRING, ["a", "b"]),
    nested: N.compound({ flag: N.byte(1), arr: N.list(TAG.COMPOUND, [N.compound({ x: N.int(7) })]) })
  });
}

for (const littleEndian of [false, true]) {
  test(`NBT round-trip, ${littleEndian ? "little" : "big"}-endian`, () => {
    const bytes = encodeNbt(sample(), { littleEndian, name: "root" });
    const decoded = decodeNbt(bytes, { littleEndian });
    assert.equal(decoded.type, TAG.COMPOUND);
    assert.equal(decoded.name, "root");
    assert.equal(decoded.value.byte, -5);
    assert.equal(decoded.value.long, 1234567890123n);
    assert.equal(decoded.value.str, "héllo");
    assert.deepEqual(decoded.value.ba, [-128, -1, 0, 127]);
    assert.deepEqual(decoded.value.la, [1n, -9223372036854775808n]);
    assert.equal(decoded.value.nested.arr[0].x, 7);
  });
}

test("wrong-endian decode does not accidentally succeed", () => {
  const bytes = encodeNbt(sample(), { littleEndian: true });
  assert.throws(() => decodeNbt(bytes, { littleEndian: false }), /NBT|TRUNCATED|BAD|TRAILING|LIMIT/);
});

test("NBT rejects truncation, invalid list lengths and node bombs", () => {
  const bytes = encodeNbt(sample(), { littleEndian: true });
  assert.throws(() => decodeNbt(bytes.subarray(0, 20), { littleEndian: true }), /ended unexpectedly|node count|exceeds|Unknown NBT/);
  const bomb = encodeNbt(N.compound({ a: N.list(TAG.INT, Array.from({ length: 100 }, (_, i) => N.int(i))) }), { littleEndian: true });
  assert.throws(() => decodeNbt(bomb, { littleEndian: true, limits: { maxNbtNodes: 10, maxNbtDepth: 10 } }), /node count/);
});

test("gzip decompression has a bounded output and detects non-gzip data", () => {
  const raw = Buffer.from("not nbt but bounded");
  assert.equal(decompressNbtFile(raw, { maxUncompressedBytes: 100 }).toString(), raw.toString());
  const gz = zlib.gzipSync(Buffer.alloc(2000, 1));
  assert.throws(() => decompressNbtFile(gz, { maxUncompressedBytes: 100 }), /Gzip decompression failed|exceeds/);
});
