// Standalone ISO-18004 byte-mode QR encoder (Version 2-M: 25x25, Version 3-M: 29x29)

interface QrVersionSpec {
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  alignment: number;
  maxBytes: number;
}

const VERSION_2_M: QrVersionSpec = {
  size: 25,
  dataCodewords: 28,
  ecCodewords: 16,
  alignment: 18,
  maxBytes: 26,
};

const VERSION_3_M: QrVersionSpec = {
  size: 29,
  dataCodewords: 44,
  ecCodewords: 26,
  alignment: 22,
  maxBytes: 42,
};

// Error correction level M format info bits for masks 0..7 (BCH encoded, masked with 0x5412)
const FORMAT_INFO_LEVEL_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0,
] as const;

// GF(256) lookup tables using primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeReedSolomonEc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildGeneratorPoly(ecCount);
  const msg = new Uint8Array(data.length + ecCount);
  msg.set(data);

  for (let i = 0; i < data.length; i++) {
    const lead = msg[i];
    if (lead === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      msg[i + j] ^= gfMul(gen[j], lead);
    }
  }

  return msg.slice(data.length);
}

function encodeByteDataCodewords(rawBytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const payload = rawBytes.slice(0, spec.maxBytes);
  const bits: number[] = [];

  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const byte of payload) {
    pushBits(byte, 8);
  }

  const maxBits = spec.dataCodewords * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords = new Uint8Array(spec.dataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length && idx < spec.dataCodewords; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | (bits[i + b] ?? 0);
    }
    codewords[idx++] = byte;
  }

  let toggle = true;
  while (idx < spec.dataCodewords) {
    codewords[idx++] = toggle ? 0xec : 0x11;
    toggle = !toggle;
  }

  return codewords;
}

function createEmptyGrid(size: number): { modules: boolean[][]; reserved: boolean[][] } {
  const modules = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const reserved = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  return { modules, reserved };
}

function setModule(
  modules: boolean[][],
  reserved: boolean[][],
  size: number,
  r: number,
  c: number,
  val: boolean,
  isReserved = true
) {
  if (r < 0 || r >= size || c < 0 || c >= size) return;
  modules[r][c] = val;
  if (isReserved) reserved[r][c] = true;
}

function placeFinderPattern(
  modules: boolean[][],
  reserved: boolean[][],
  size: number,
  top: number,
  left: number
) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setModule(modules, reserved, size, r, c, inOuter && (onBorder || inCenter), true);
    }
  }
}

function placeAlignmentPattern(
  modules: boolean[][],
  reserved: boolean[][],
  size: number,
  centerR: number,
  centerC: number
) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
      setModule(modules, reserved, size, centerR + dr, centerC + dc, dark, true);
    }
  }
}

function placeFormatInfo(
  modules: boolean[][],
  reserved: boolean[][],
  size: number,
  maskId: number
) {
  const bits = FORMAT_INFO_LEVEL_M[maskId];

  for (let i = 0; i < 15; i++) {
    const bit = ((bits >> i) & 1) === 1;

    if (i < 6) {
      setModule(modules, reserved, size, i, 8, bit, true);
    } else if (i < 8) {
      setModule(modules, reserved, size, i + 1, 8, bit, true);
    } else {
      setModule(modules, reserved, size, size - 15 + i, 8, bit, true);
    }

    if (i < 8) {
      setModule(modules, reserved, size, 8, size - i - 1, bit, true);
    } else if (i < 9) {
      setModule(modules, reserved, size, 8, 15 - i, bit, true);
    } else {
      setModule(modules, reserved, size, 8, 15 - i - 1, bit, true);
    }
  }

  setModule(modules, reserved, size, size - 8, 8, true, true);
}

function applyMask(maskId: number, r: number, c: number): boolean {
  switch (maskId) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function computePenalty(modules: boolean[][], size: number): number {
  let penalty = 0;

  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === modules[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) dark++;
    }
  }
  const pct = (dark * 100) / (size * size);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return penalty;
}

function buildMatrix(allBytes: Uint8Array, spec: QrVersionSpec, maskId: number): boolean[][] {
  const { size } = spec;
  const { modules, reserved } = createEmptyGrid(size);

  placeFinderPattern(modules, reserved, size, 0, 0);
  placeFinderPattern(modules, reserved, size, 0, size - 7);
  placeFinderPattern(modules, reserved, size, size - 7, 0);
  placeAlignmentPattern(modules, reserved, size, spec.alignment, spec.alignment);

  for (let i = 8; i < size - 8; i++) {
    setModule(modules, reserved, size, 6, i, i % 2 === 0, true);
    setModule(modules, reserved, size, i, 6, i % 2 === 0, true);
  }

  placeFormatInfo(modules, reserved, size, maskId);

  let bitIdx = 0;
  const totalBits = allBytes.length * 8;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;

    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset++) {
        const c = rightCol - offset;
        if (reserved[r][c]) continue;
        let bit = false;
        if (bitIdx < totalBits) {
          const byte = allBytes[bitIdx >> 3];
          bit = ((byte >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        if (applyMask(maskId, r, c)) bit = !bit;
        modules[r][c] = bit;
      }
    }

    upward = !upward;
  }

  return modules;
}

export function encodeQrMatrix(text: string): boolean[][] {
  const rawBytes = new TextEncoder().encode(text);
  const spec = rawBytes.length <= VERSION_2_M.maxBytes ? VERSION_2_M : VERSION_3_M;
  const data = encodeByteDataCodewords(rawBytes, spec);
  const ec = computeReedSolomonEc(data, spec.ecCodewords);
  const combined = new Uint8Array(data.length + ec.length);
  combined.set(data);
  combined.set(ec, data.length);

  let bestScore = Number.POSITIVE_INFINITY;
  let bestMatrix: boolean[][] = [];

  for (let mask = 0; mask < 8; mask++) {
    const candidate = buildMatrix(combined, spec, mask);
    const score = computePenalty(candidate, spec.size);
    if (score < bestScore) {
      bestScore = score;
      bestMatrix = candidate;
    }
  }

  return bestMatrix;
}
