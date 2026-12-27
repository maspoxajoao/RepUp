import zlib from "node:zlib";

interface IconSpec {
  size: number;
  maskable: boolean;
}

const ICON_SPECS: Record<string, IconSpec> = {
  "icon-192.png": { size: 192, maskable: false },
  "icon-512.png": { size: 512, maskable: false },
  "icon-512-maskable.png": { size: 512, maskable: true },
  "apple-touch-icon.png": { size: 180, maskable: false },
};

const iconCache = new Map<string, Buffer>();

// Tabela CRC32 para chunks PNG (especificação ISO/IEC 15948)
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // Filtro PNG tipo 0 (None)
    raw.set(
      rgba.subarray(y * stride, (y + 1) * stride),
      y * (stride + 1) + 1,
    );
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // Bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function inRoundedRect(
  x: number,
  y: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
): boolean {
  if (x < x0 || x > x0 + w || y < y0 || y > y0 + h) return false;
  const rx = Math.max(0, Math.min(r, w / 2, h / 2));
  const cx = x < x0 + rx ? x0 + rx : x > x0 + w - rx ? x0 + w - rx : x;
  const cy = y < y0 + rx ? y0 + rx : y > y0 + h - rx ? y0 + h - rx : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= rx * rx;
}

// Renderiza o símbolo técnico do RepUp (#0E1012 / #181B1F / #F1F3F5 / #D4FF00)
function renderRepUpPng(size: number, maskable: boolean): Buffer {
  const rgba = new Uint8Array(size * size * 4);
  const scale = maskable ? 0.78 : 1;
  const offset = (1 - scale) / 2;

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const nx = (px + 0.5) / size;
      const ny = (py + 0.5) / size;

      // Coordenadas normalizadas na grade 512x512
      const gx = ((nx - offset) / scale) * 512;
      const gy = ((ny - offset) / scale) * 512;

      // Fundo base #0E1012
      let r = 0x0e;
      let g = 0x10;
      let b = 0x12;

      // Painel interno #181B1F com borda #272C33
      if (!maskable && inRoundedRect(gx, gy, 24, 24, 464, 464, 72)) {
        const inner = inRoundedRect(gx, gy, 32, 32, 448, 448, 64);
        if (inner) {
          r = 0x18;
          g = 0x1b;
          b = 0x1f;
        } else {
          r = 0x27;
          g = 0x2c;
          b = 0x33;
        }
      }

      // Monograma geométrico "R" em #F1F3F5
      const inStem = gx >= 152 && gx <= 202 && gy >= 140 && gy <= 372;
      const inTopBar = gx >= 152 && gx <= 264 && gy >= 140 && gy <= 188;
      const inMidBar = gx >= 152 && gx <= 264 && gy >= 248 && gy <= 292;
      const bowlDx = gx - 260;
      const bowlDy = gy - 216;
      const bowlDist = Math.hypot(bowlDx, bowlDy);
      const inBowl = gx >= 256 && bowlDist <= 76 && bowlDist >= 30;
      const legProgress = (gy - 284) / 88;
      const legCenter = 248 + legProgress * 64;
      const inLeg =
        gy >= 284 &&
        gy <= 372 &&
        Math.abs(gx - legCenter) <= 27;

      if (inStem || inTopBar || inMidBar || inBowl || inLeg) {
        r = 0xf1;
        g = 0xf3;
        b = 0xf5;
      }

      // Ponto de destaque técnico #D4FF00 (assinatura visual do RepUp)
      if (inRoundedRect(gx, gy, 336, 320, 52, 52, 10)) {
        r = 0xd4;
        g = 0xff;
        b = 0x00;
      }

      const idx = (py * size + px) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  return encodeRgbaPng(size, size, rgba);
}

export function getPwaIconBuffer(name: string): Buffer | null {
  const spec = ICON_SPECS[name];
  if (!spec) return null;

  const cached = iconCache.get(name);
  if (cached) return cached;

  const rendered = renderRepUpPng(spec.size, spec.maskable);
  iconCache.set(name, rendered);
  return rendered;
}
