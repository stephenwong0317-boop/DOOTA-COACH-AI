import zlib from "zlib";
import fs from "fs";
import path from "path";

export type RgbaColor = [number, number, number, number];

// Minimal crisp 5x7 uppercase ASCII bitmap font (no native dependencies required)
const FONT_5X7: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "00100", "00100"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "?": ["01110", "10001", "00010", "00100", "00100", "00000", "00100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function bgraToRgba(bgra: Buffer): Buffer {
  const out = Buffer.allocUnsafe(bgra.length);
  for (let i = 0; i < bgra.length; i += 4) {
    out[i] = bgra[i + 2];
    out[i + 1] = bgra[i + 1];
    out[i + 2] = bgra[i];
    out[i + 3] = bgra[i + 3];
  }
  return out;
}

export function encodeRgbaToPng(rgba: Buffer, width: number, height: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function setPixel(rgba: Buffer, width: number, height: number, x: number, y: number, color: RgbaColor) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const idx = (y * width + x) * 4;
  const a = color[3] / 255;
  rgba[idx] = Math.round(rgba[idx] * (1 - a) + color[0] * a);
  rgba[idx + 1] = Math.round(rgba[idx + 1] * (1 - a) + color[1] * a);
  rgba[idx + 2] = Math.round(rgba[idx + 2] * (1 - a) + color[2] * a);
  rgba[idx + 3] = 255;
}

export function drawFilledRect(
  rgba: Buffer,
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: RgbaColor
) {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(width - 1, Math.round(x + w));
  const y1 = Math.min(height - 1, Math.round(y + h));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      setPixel(rgba, width, height, px, py, color);
    }
  }
}

export function drawRect(
  rgba: Buffer,
  width: number,
  height: number,
  x: number,
  y: number,
  w: number,
  h: number,
  color: RgbaColor,
  thickness = 1
) {
  const t = Math.max(1, thickness);
  drawFilledRect(rgba, width, height, x, y, w, t - 1, color);
  drawFilledRect(rgba, width, height, x, y + h - t + 1, w, t - 1, color);
  drawFilledRect(rgba, width, height, x, y, t - 1, h, color);
  drawFilledRect(rgba, width, height, x + w - t + 1, y, t - 1, h, color);
}

export function drawLabel(
  rgba: Buffer,
  width: number,
  height: number,
  x: number,
  y: number,
  text: string,
  fg: RgbaColor = [255, 255, 255, 255],
  bg: RgbaColor = [10, 12, 16, 225],
  scale = 1
) {
  const upper = text.toUpperCase();
  const charW = 6 * scale;
  const textW = upper.length * charW + 4;
  const textH = 7 * scale + 4;
  const clampedX = Math.max(1, Math.min(width - textW - 1, Math.round(x)));
  const clampedY = Math.max(1, Math.min(height - textH - 1, Math.round(y)));

  drawFilledRect(rgba, width, height, clampedX, clampedY, textW, textH, bg);

  let cursorX = clampedX + 2;
  const cursorY = clampedY + 2;
  for (const ch of upper) {
    const glyph = FONT_5X7[ch] || FONT_5X7["?"];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] === "1") {
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              setPixel(rgba, width, height, cursorX + gx * scale + sx, cursorY + gy * scale + sy, fg);
            }
          }
        }
      }
    }
    cursorX += charW;
  }
}

export interface MinimapAnnotationMarker {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  label: string;
  color: RgbaColor;
}

export function saveAnnotatedMinimapPng(
  rgbaInput: Buffer,
  width: number,
  height: number,
  markers: MinimapAnnotationMarker[],
  filePath: string
): void {
  const copy = Buffer.from(rgbaInput);
  const scale = width >= 300 ? 2 : 1;

  for (const m of markers) {
    const px = Math.round(m.x * width);
    const py = Math.round(m.y * height);
    const box = width >= 300 ? 12 : 7;
    drawRect(copy, width, height, px - box, py - box, box * 2, box * 2, m.color, width >= 300 ? 2 : 1);
    drawLabel(copy, width, height, px - box, py - box - (7 * scale + 6), m.label, [255, 255, 255, 255], [10, 12, 16, 230], scale);
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, encodeRgbaToPng(copy, width, height));
}

export interface TopBarSlotAnnotation {
  name: string;
  dead?: boolean;
  xFrac: number;
  wFrac: number;
}

export function saveAnnotatedTopBarPng(
  rgbaInput: Buffer,
  width: number,
  height: number,
  slots: TopBarSlotAnnotation[],
  filePath: string
): void {
  // Extend canvas below the top bar so labels never obscure hero portraits
  const extraH = 26;
  const out = Buffer.alloc(width * (height + extraH) * 4);
  rgbaInput.copy(out, 0, 0, width * height * 4);
  drawFilledRect(out, width, height + extraH, 0, height, width, extraH, [12, 15, 20, 255]);

  for (const slot of slots) {
    const sx = Math.round(slot.xFrac * width);
    const sw = Math.max(12, Math.round(slot.wFrac * width));
    const borderColor: RgbaColor = slot.dead ? [150, 150, 150, 255] : [212, 164, 70, 255];
    drawRect(out, width, height + extraH, sx, 1, sw - 1, height - 2, borderColor, 2);
    const label = slot.dead ? `${slot.name.slice(0, 7)} D` : slot.name.slice(0, 9);
    drawLabel(
      out,
      width,
      height + extraH,
      sx + 2,
      height + 6,
      label,
      slot.dead ? [180, 180, 180, 255] : [255, 230, 140, 255],
      [12, 15, 20, 255],
      1
    );
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, encodeRgbaToPng(out, width, height + extraH));
}
