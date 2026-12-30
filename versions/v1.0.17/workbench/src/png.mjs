import zlib from "node:zlib";
import { fail } from "./errors.mjs";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const t = Buffer.from(type, "ascii");
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  t.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([t, data])), 8 + data.length);
  return out;
}

/** Encode an RGBA8888 buffer as a non-interlaced PNG. */
export function encodePng(width, height, rgba) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    fail("BAD_PNG_SIZE", "PNG dimensions must be positive integers");
  }
  if (rgba.length !== width * height * 4) fail("BAD_PNG_PIXELS", "RGBA buffer length does not match dimensions");
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * Decode a modest, non-interlaced PNG (color types 0, 2, 4, 6; bit depth 8).
 * This deliberately accepts only formats that common block texture packs use.
 */
export function decodePng(buf, maxBytes = 8 * 1024 * 1024) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 8).equals(SIGNATURE)) {
    fail("BAD_PNG", "Not a PNG file");
  }
  if (buf.length > maxBytes) fail("PNG_TOO_LARGE", `PNG exceeds ${maxBytes} bytes`);
  let offset = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  let ended = false;
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    if (len > buf.length - offset - 12) fail("BAD_PNG", "PNG chunk length exceeds file");
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === "IHDR") {
      if (len !== 13) fail("BAD_PNG", "Invalid IHDR");
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[10] !== 0 || data[11] !== 0) fail("UNSUPPORTED_PNG", "Compressed or filtered PNG headers are unsupported");
      interlace = data[12];
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      ended = true;
      break;
    }
    offset += 12 + len;
  }
  if (!width || !height || !ended) fail("BAD_PNG", "PNG is missing IHDR/IDAT/IEND");
  if (bitDepth !== 8 || interlace !== 0 || ![0, 2, 4, 6].includes(colorType)) {
    fail("UNSUPPORTED_PNG", "Only 8-bit non-interlaced grayscale/RGB/RGBA PNG textures are supported");
  }
  if (width > 4096 || height > 4096 || width * height > 16 * 1024 * 1024) fail("PNG_TOO_LARGE", "PNG dimensions exceed safety limits");
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  const bpp = channels;
  const stride = width * bpp;
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height + 1 });
  } catch (err) {
    fail("BAD_PNG", `Unable to inflate PNG data: ${err.message}`);
  }
  if (raw.length !== (stride + 1) * height) fail("BAD_PNG", "PNG pixel data length mismatch");
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[y * stride + x - bpp] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) v = (v + paeth(a, b, c)) & 255;
      else if (filter !== 0) fail("BAD_PNG", `Unsupported PNG row filter ${filter}`);
      pixels[y * stride + x] = v;
    }
  }
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (colorType === 6) {
      rgba[i * 4] = pixels[i * 4];
      rgba[i * 4 + 1] = pixels[i * 4 + 1];
      rgba[i * 4 + 2] = pixels[i * 4 + 2];
      rgba[i * 4 + 3] = pixels[i * 4 + 3];
    } else if (colorType === 2) {
      rgba[i * 4] = pixels[i * 3];
      rgba[i * 4 + 1] = pixels[i * 3 + 1];
      rgba[i * 4 + 2] = pixels[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    } else if (colorType === 0) {
      const g = pixels[i];
      rgba[i * 4] = g; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = g; rgba[i * 4 + 3] = 255;
    } else {
      const g = pixels[i * 2];
      rgba[i * 4] = g; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = g; rgba[i * 4 + 3] = pixels[i * 2 + 1];
    }
  }
  return { width, height, rgba };
}
