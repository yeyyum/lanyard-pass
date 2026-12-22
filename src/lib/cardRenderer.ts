import QRCode from "qrcode";
import { brand, type CardOrientation, type CardTheme } from "../config";

export type { CardOrientation, CardTheme };

export interface CardData {
  fullName: string;
  handle: string;
  role: string;
  contact: string;
  passId: string;
  issuedDateLabel: string;
  photoDataUrl: string | null;
  theme: CardTheme;
  orientation: CardOrientation;
}

const SANS_FONT =
  '"Helvetica Neue", "Segoe UI", Arial, -apple-system, BlinkMacSystemFont, sans-serif';
const MONO_FONT = 'ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace';

const BARCODE_PATTERN = [
  4, 2, 2, 3, 5, 2, 2, 2, 4, 2, 6, 2, 2, 3, 2, 5, 3, 2, 2, 4, 2, 3, 5, 2, 2, 2,
  4, 3,
];

export function generatePassId(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const year = new Date().getFullYear();
  let suffix = "";
  const buf = new Uint8Array(4);

  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < 4; i++) {
      suffix += chars[buf[i] % chars.length];
    }
  } else {
    for (let i = 0; i < 4; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
  }

  return `${brand.idPrefix}-${year}-${suffix}`;
}

export function getIssuedDateLabel(): string {
  return new Intl.DateTimeFormat(brand.dateLocale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date());
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  fontWeight: number,
  fontFamily: string
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minSize;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "pass"
  );
}

// CR-80 card front (vertical 840x1320 or horizontal 1320x840 @ 2x)
export async function renderCardFrontCanvas(
  data: CardData
): Promise<HTMLCanvasElement> {
  const isHorizontal = data.orientation === "horizontal";
  const W = isHorizontal ? 1320 : 840;
  const H = isHorizontal ? 840 : 1320;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isDark = data.theme === "dark";
  const bg = isDark ? "#111317" : "#F9F9FA";
  const ink = isDark ? "#F4F4F5" : "#111214";
  const muted = isDark ? "#9CA3AF" : "#52525B";
  const labelInk = isDark ? "#71717A" : "#6B7280";
  const border = isDark ? "rgba(255,255,255,0.14)" : "rgba(17,18,20,0.15)";
  const rule = isDark ? "rgba(255,255,255,0.1)" : "rgba(17,18,20,0.11)";
  const photoBg = isDark ? "#0A0B0E" : "#EFEFF1";

  const [logoImg, userPhotoImg] = await Promise.all([
    loadImage(isDark ? brand.logoDark : brand.logoLight),
    data.photoDataUrl ? loadImage(data.photoDataUrl) : Promise.resolve(null),
  ]);

  ctx.save();
  roundRectPath(ctx, 2, 2, W - 4, H - 4, 24);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.clip();

  // Lanyard slot
  roundRectPath(ctx, W / 2 - 56, isHorizontal ? 26 : 34, 112, 18, 9);
  ctx.fillStyle = isDark ? "#050608" : "#D4D4D8";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(17,18,20,0.16)";
  ctx.stroke();

  const padX = isHorizontal ? 60 : 64;
  const headerCenterY = isHorizontal ? 94 : 118;
  const logoDrawSize = isHorizontal ? 40 : 44;

  if (logoImg) {
    ctx.drawImage(
      logoImg,
      padX,
      headerCenterY - logoDrawSize / 2,
      logoDrawSize,
      logoDrawSize
    );
  }

  ctx.fillStyle = ink;
  ctx.font = `600 ${isHorizontal ? 28 : 30}px ${SANS_FONT}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(brand.name, padX + (isHorizontal ? 52 : 58), headerCenterY + 1);

  ctx.fillStyle = labelInk;
  ctx.font = `500 ${isHorizontal ? 15 : 16}px ${SANS_FONT}`;
  ctx.textAlign = "right";
  ctx.fillText(brand.cardLabel, W - padX, headerCenterY + 1);

  const headerLineY = isHorizontal ? 136 : 168;
  ctx.strokeStyle = rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, headerLineY);
  ctx.lineTo(W - padX, headerLineY);
  ctx.stroke();

  const photoW = isHorizontal ? 264 : 276;
  const photoH = isHorizontal ? 312 : 316;
  const photoX = isHorizontal ? padX : W / 2 - photoW / 2;
  const photoY = isHorizontal ? 180 : 224;

  ctx.save();
  roundRectPath(ctx, photoX, photoY, photoW, photoH, 10);
  ctx.fillStyle = photoBg;
  ctx.fill();
  ctx.clip();

  if (userPhotoImg) {
    const imgRatio = userPhotoImg.width / Math.max(1, userPhotoImg.height);
    const boxRatio = photoW / photoH;
    let drawW = photoW;
    let drawH = photoH;
    let drawX = photoX;
    let drawY = photoY;
    if (imgRatio > boxRatio) {
      drawW = photoH * imgRatio;
      drawX = photoX - (drawW - photoW) / 2;
    } else {
      drawH = photoW / imgRatio;
      drawY = photoY - (drawH - photoH) / 2;
    }
    ctx.drawImage(userPhotoImg, drawX, drawY, drawW, drawH);
  } else if (logoImg) {
    const logoSize = isHorizontal ? 128 : 136;
    ctx.drawImage(
      logoImg,
      photoX + (photoW - logoSize) / 2,
      photoY + (photoH - logoSize) / 2,
      logoSize,
      logoSize
    );
  }
  ctx.restore();

  roundRectPath(ctx, photoX, photoY, photoW, photoH, 10);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = rule;
  ctx.stroke();

  const infoX = isHorizontal ? 372 : padX;
  const infoEndX = W - padX;
  const infoMaxW = infoEndX - infoX;

  const displayName = data.fullName.trim() || brand.defaultHolderName;
  const nameSize = fitFontSize(
    ctx,
    displayName,
    infoMaxW,
    46,
    28,
    600,
    SANS_FONT
  );
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink;
  ctx.font = `600 ${nameSize}px ${SANS_FONT}`;
  ctx.fillText(displayName, infoX, isHorizontal ? 224 : 628);

  ctx.fillStyle = muted;
  ctx.font = `400 ${isHorizontal ? 24 : 25}px ${SANS_FONT}`;
  ctx.fillText(data.role, infoX, isHorizontal ? 264 : 668);

  const cleanHandle = data.handle.trim().replace(/^@+/, "");
  if (cleanHandle) {
    ctx.fillStyle = labelInk;
    ctx.font = `400 ${isHorizontal ? 19 : 20}px ${SANS_FONT}`;
    ctx.fillText(`@${cleanHandle}`, infoX, isHorizontal ? 296 : 702);
  }

  const cleanContact = data.contact.trim();
  const rows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: "ID No", value: data.passId, mono: true },
    { label: "Issued", value: data.issuedDateLabel },
  ];
  if (cleanContact) {
    rows.push({ label: "Contact", value: cleanContact });
  }

  const metaTop = isHorizontal ? 336 : 762;
  const rowH = isHorizontal ? 60 : 70;
  rows.forEach((row, idx) => {
    const ry = metaTop + idx * rowH;
    ctx.strokeStyle = rule;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(infoX, ry);
    ctx.lineTo(infoEndX, ry);
    ctx.stroke();

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = labelInk;
    ctx.font = `400 20px ${SANS_FONT}`;
    ctx.fillText(row.label, infoX, ry + rowH / 2);

    ctx.textAlign = "right";
    ctx.fillStyle = ink;
    const valFont = row.mono ? MONO_FONT : SANS_FONT;
    const valSize = fitFontSize(ctx, row.value, 430, 22, 16, 500, valFont);
    ctx.font = `500 ${valSize}px ${valFont}`;
    ctx.fillText(row.value, infoEndX, ry + rowH / 2);
  });

  ctx.strokeStyle = rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(infoX, metaTop + rows.length * rowH);
  ctx.lineTo(infoEndX, metaTop + rows.length * rowH);
  ctx.stroke();

  const barcodeY = isHorizontal ? 632 : H - 236 + 52;
  const barcodeH = isHorizontal ? 54 : 60;
  ctx.fillStyle = isDark ? "rgba(244,244,245,0.82)" : "rgba(17,18,20,0.85)";
  let bx = padX;
  for (let i = 0; i < BARCODE_PATTERN.length; i++) {
    const bw = BARCODE_PATTERN[i] * 2;
    if (i % 2 === 0) {
      ctx.fillRect(bx, barcodeY, bw, barcodeH);
    }
    bx += bw + 4;
  }

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = ink;
  ctx.font = `500 22px ${SANS_FONT}`;
  ctx.fillText(brand.domain, padX, isHorizontal ? 724 : H - 236 + 150);

  ctx.fillStyle = labelInk;
  ctx.font = `400 18px ${MONO_FONT}`;
  ctx.fillText(data.passId, padX, isHorizontal ? 754 : H - 236 + 180);

  const qrBoxSize = 156;
  const qrX = W - padX - qrBoxSize;
  const qrY = isHorizontal ? 620 : H - 236 + 34;

  const qrCanvas = document.createElement("canvas");
  await QRCode.toCanvas(qrCanvas, brand.qrUrl, {
    width: qrBoxSize,
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#09090b", light: "#ffffff" },
  });

  ctx.save();
  roundRectPath(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 6);
  ctx.clip();
  ctx.drawImage(qrCanvas, qrX, qrY, qrBoxSize, qrBoxSize);
  ctx.restore();

  roundRectPath(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 6);
  ctx.lineWidth = 1;
  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.16)" : "rgba(17,18,20,0.14)";
  ctx.stroke();

  ctx.restore();

  roundRectPath(ctx, 2, 2, W - 4, H - 4, 24);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = border;
  ctx.stroke();

  return canvas;
}

// CR-80 card back with magnetic stripe and return notice
export async function renderCardBackCanvas(
  data: Pick<CardData, "theme" | "passId" | "orientation">
): Promise<HTMLCanvasElement> {
  const isHorizontal = data.orientation === "horizontal";
  const W = isHorizontal ? 1320 : 840;
  const H = isHorizontal ? 840 : 1320;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isDark = data.theme === "dark";
  const bg = isDark ? "#0F1115" : "#F3F4F6";
  const ink = isDark ? "#F4F4F5" : "#111214";
  const muted = isDark ? "#71717A" : "#52525B";
  const border = isDark ? "rgba(255,255,255,0.14)" : "rgba(17,18,20,0.15)";
  const rule = isDark ? "rgba(255,255,255,0.1)" : "rgba(17,18,20,0.1)";

  const logoImg = await loadImage(isDark ? brand.logoDark : brand.logoLight);

  ctx.save();
  roundRectPath(ctx, 2, 2, W - 4, H - 4, 24);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.clip();

  roundRectPath(ctx, W / 2 - 56, isHorizontal ? 26 : 34, 112, 18, 9);
  ctx.fillStyle = isDark ? "#050608" : "#D4D4D8";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(17,18,20,0.16)";
  ctx.stroke();

  ctx.fillStyle = "#040507";
  ctx.fillRect(0, isHorizontal ? 86 : 108, W, isHorizontal ? 92 : 86);

  if (logoImg) {
    const logoSize = isHorizontal ? 120 : 160;
    ctx.drawImage(
      logoImg,
      W / 2 - logoSize / 2,
      isHorizontal ? 296 : 474,
      logoSize,
      logoSize
    );
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = ink;
  ctx.font = `600 ${isHorizontal ? 38 : 40}px ${SANS_FONT}`;
  ctx.fillText(brand.name, W / 2, isHorizontal ? 464 : 692);

  const ruleY = isHorizontal ? 614 : 1030;
  ctx.strokeStyle = rule;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(88, ruleY);
  ctx.lineTo(W - 88, ruleY);
  ctx.stroke();

  ctx.fillStyle = muted;
  ctx.font = `400 18px ${SANS_FONT}`;
  ctx.fillText(`Property of ${brand.name}.`, W / 2, isHorizontal ? 668 : 1086);
  ctx.fillText(
    `If found, contact ${brand.contactEmail}.`,
    W / 2,
    isHorizontal ? 702 : 1120
  );

  ctx.fillStyle = ink;
  ctx.font = `500 19px ${MONO_FONT}`;
  ctx.fillText(
    `${data.passId}  ·  ${brand.domain}`,
    W / 2,
    isHorizontal ? 762 : 1184
  );

  ctx.restore();

  roundRectPath(ctx, 2, 2, W - 4, H - 4, 24);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = border;
  ctx.stroke();

  return canvas;
}

// Woven twill fabric strap texture with repeating logo and wordmark
export async function renderLanyardStrapCanvas(): Promise<HTMLCanvasElement> {
  const W = 256;
  const H = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const logoImg = await loadImage(brand.logoDark);

  ctx.fillStyle = "#111318";
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = 1;
  for (let y = -W; y < H + W; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y + W * 0.28);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(16, H);
  ctx.moveTo(W - 16, 0);
  ctx.lineTo(W - 16, H);
  ctx.stroke();
  ctx.setLineDash([]);

  const repeats = 3;
  const segmentH = H / repeats;

  for (let i = 0; i < repeats; i++) {
    const centerY = i * segmentH + segmentH / 2;

    ctx.save();
    ctx.translate(W / 2, centerY);
    ctx.rotate(-Math.PI / 2);

    const text = brand.lanyardText;
    ctx.font = `600 42px ${SANS_FONT}`;
    const textW = ctx.measureText(text).width;
    const iconSize = 44;
    const gap = 14;
    const totalW = (logoImg ? iconSize + gap : 0) + textW;
    const startX = -totalW / 2;

    if (logoImg) {
      ctx.drawImage(logoImg, startX, -iconSize / 2, iconSize, iconSize);
    }

    ctx.fillStyle = "rgba(244,244,245,0.92)";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, startX + (logoImg ? iconSize + gap : 0), 2);

    ctx.restore();

    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.beginPath();
    ctx.arc(W / 2, (i + 1) * segmentH, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

export async function downloadCardPng(data: CardData): Promise<void> {
  const canvas = await renderCardFrontCanvas(data);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png")
  );
  if (!blob) throw new Error("Failed to export PNG.");

  const brandSlug = slugify(brand.name);
  const holderSlug = slugify(data.fullName || "pass");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${brandSlug}-${holderSlug}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
