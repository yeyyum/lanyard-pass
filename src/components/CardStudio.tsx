import { lazy, Suspense, useMemo, useRef, useState } from "react";
import {
  Box,
  Check,
  Download,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { brand, type CardTheme } from "../config";
import {
  downloadCardPng,
  generatePassId,
  getIssuedDateLabel,
  type CardData,
} from "../lib/cardRenderer";
import { encodeQrMatrix } from "../lib/qr";

const LanyardModal = lazy(() => import("./LanyardModal"));

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const BARCODE_WIDTHS = [3, 1, 2, 1, 3, 2, 1, 3, 1, 2, 1, 2, 3, 1, 2, 1];

export function CardStudio() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState("");
  const [handle, setHandle] = useState("");
  const [role, setRole] = useState<string>(brand.defaultRole);
  const [contact, setContact] = useState("");
  const [theme, setTheme] = useState<CardTheme>(brand.defaultTheme);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [passId, setPassId] = useState<string>(() => generatePassId());
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [show3DModal, setShow3DModal] = useState(false);

  const issuedDateLabel = useMemo(() => getIssuedDateLabel(), []);
  const qrMatrix = useMemo(() => encodeQrMatrix(brand.qrUrl), []);
  const isDark = theme === "dark";

  const cardData = useMemo<CardData>(
    () => ({
      fullName,
      handle,
      role,
      contact,
      passId,
      issuedDateLabel,
      photoDataUrl,
      theme,
    }),
    [fullName, handle, role, contact, passId, issuedDateLabel, photoDataUrl, theme]
  );

  const handlePhotoFile = (file: File | null | undefined) => {
    setUploadError(null);
    if (!file) return;
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setUploadError("Please upload a PNG, JPG, or WEBP image.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("Image size must be under 5 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPhotoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadCardPng(cardData);
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 2200);
    } finally {
      setDownloading(false);
    }
  };

  const cleanHandle = handle.trim().replace(/^@+/, "");
  const displayName = fullName.trim() || brand.defaultHolderName;
  const activeLogo = isDark ? brand.logoDark : brand.logoLight;

  return (
    <section>
      <div className="mb-8">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-[#fafafa] sm:text-[32px]">
          ID Card Studio
        </h1>
        <p className="mt-2 max-w-[56ch] text-sm leading-relaxed text-[#9ca3af]">
          Fill in the fields, switch between matte black and matte white, inspect
          the badge on a 3D lanyard, or export a 2x PNG.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 rounded-2xl border border-white/[0.09] bg-[#0d0e10] p-6 sm:p-7 lg:col-span-7">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="card-fullname"
                className="block text-xs font-medium text-[#d4d4d8]"
              >
                Full Name
              </label>
              <input
                id="card-fullname"
                type="text"
                maxLength={36}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={brand.defaultHolderName}
                className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#08090b] px-3.5 text-sm text-[#fafafa] placeholder:text-[#52525b] focus:border-white/35 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="card-handle"
                className="block text-xs font-medium text-[#d4d4d8]"
              >
                Handle (optional)
              </label>
              <input
                id="card-handle"
                type="text"
                maxLength={24}
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="@username"
                className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#08090b] px-3.5 text-sm text-[#fafafa] placeholder:text-[#52525b] focus:border-white/35 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#d4d4d8]">Role</span>
            <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {brand.roles.map((option) => {
                const active = role === option;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setRole(option)}
                    className={`cursor-pointer rounded-lg border px-3.5 py-2.5 text-center text-xs font-medium transition-colors ${
                      active
                        ? "border-[#fafafa] bg-[#fafafa] text-[#08090a]"
                        : "border-white/[0.1] bg-[#08090b] text-[#a1a1aa] hover:border-white/[0.24] hover:text-[#fafafa]"
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="card-contact"
              className="block text-xs font-medium text-[#d4d4d8]"
            >
              Contact (optional)
            </label>
            <input
              id="card-contact"
              type="text"
              maxLength={32}
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder={brand.contactEmail}
              className="mt-1.5 h-10 w-full rounded-lg border border-white/[0.1] bg-[#08090b] px-3.5 text-sm text-[#fafafa] placeholder:text-[#52525b] focus:border-white/35 focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-[#d4d4d8]">
              Portrait Photo (optional)
            </span>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => handlePhotoFile(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-white/[0.12] bg-[#08090b] px-4 text-xs font-medium text-[#fafafa] transition-colors hover:border-white/[0.28] hover:bg-white/[0.04]"
              >
                <Upload aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{photoDataUrl ? "Change Photo" : "Upload Photo"}</span>
              </button>

              {photoDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotoDataUrl(null);
                    if (fileInputRef.current) {
                      fileInputRef.current.value = "";
                    }
                  }}
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 text-xs text-[#a1a1aa] transition-colors hover:border-white/[0.24] hover:text-white"
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Use Logo</span>
                </button>
              )}
            </div>
            {uploadError && (
              <p className="mt-2 text-xs text-rose-400">{uploadError}</p>
            )}
            <p className="mt-2 text-[11px] text-[#71717a]">
              Defaults to the logo in src/config.ts when empty.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-5">
            <span className="text-xs font-medium text-[#d4d4d8]">
              Card Surface
            </span>
            <div className="inline-flex rounded-lg border border-white/[0.1] bg-[#08090b] p-1">
              <button
                type="button"
                onClick={() => setTheme("dark")}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                  isDark
                    ? "bg-white/[0.12] text-[#fafafa]"
                    : "text-[#71717a] hover:text-[#d4d4d8]"
                }`}
              >
                <Moon aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Matte Black</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme("light")}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                  !isDark
                    ? "bg-[#fafafa] text-[#08090a]"
                    : "text-[#71717a] hover:text-[#d4d4d8]"
                }`}
              >
                <Sun aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Matte White</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-5 lg:col-span-5">
          <div
            style={{
              backgroundColor: isDark ? "#111317" : "#F9F9FA",
              color: isDark ? "#F4F4F5" : "#111214",
              fontFamily:
                '"Helvetica Neue", "Segoe UI", Arial, -apple-system, BlinkMacSystemFont, sans-serif',
            }}
            className={`flex w-full max-w-[356px] select-none flex-col rounded-[12px] border px-7 pt-4 pb-7 shadow-[0_24px_56px_rgba(0,0,0,0.55)] ${
              isDark ? "border-white/[0.14]" : "border-[#111214]/[0.15]"
            }`}
          >
            <div
              className={`mx-auto h-2 w-12 rounded-full border ${
                isDark
                  ? "border-white/[0.14] bg-[#050608]"
                  : "border-[#111214]/[0.16] bg-[#D4D4D8]"
              }`}
            />

            <div
              className={`mt-5 flex items-center justify-between border-b pb-3.5 ${
                isDark ? "border-white/[0.1]" : "border-[#111214]/[0.11]"
              }`}
            >
              <div className="flex items-center gap-2">
                <img src={activeLogo} alt={brand.name} className="h-5 w-5" />
                <span className="text-[14px] font-semibold tracking-[-0.015em]">
                  {brand.name}
                </span>
              </div>
              <span
                className={`text-[9.5px] font-medium tracking-[0.06em] ${
                  isDark ? "text-[#71717A]" : "text-[#6B7280]"
                }`}
              >
                {brand.cardLabel}
              </span>
            </div>

            <div
              className={`mx-auto mt-6 flex h-[134px] w-[116px] items-center justify-center overflow-hidden rounded-[6px] border ${
                isDark
                  ? "border-white/[0.1] bg-[#0A0B0E]"
                  : "border-[#111214]/[0.11] bg-[#EFEFF1]"
              }`}
            >
              {photoDataUrl ? (
                <img
                  src={photoDataUrl}
                  alt={displayName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <img src={activeLogo} alt={brand.name} className="h-14 w-14" />
              )}
            </div>

            <div className="mt-6">
              <p className="truncate text-[21px] font-semibold leading-tight tracking-[-0.02em]">
                {displayName}
              </p>
              <p
                className={`mt-1 text-[13px] ${
                  isDark ? "text-[#9CA3AF]" : "text-[#52525B]"
                }`}
              >
                {role}
              </p>
              {cleanHandle && (
                <p
                  className={`mt-0.5 truncate text-[11px] ${
                    isDark ? "text-[#71717A]" : "text-[#6B7280]"
                  }`}
                >
                  @{cleanHandle}
                </p>
              )}
            </div>

            <dl
              className={`mt-5 divide-y border-y text-[11px] ${
                isDark
                  ? "divide-white/[0.1] border-white/[0.1]"
                  : "divide-[#111214]/[0.11] border-[#111214]/[0.11]"
              }`}
            >
              <div className="flex items-center justify-between py-2.5">
                <dt className={isDark ? "text-[#71717A]" : "text-[#6B7280]"}>
                  ID No
                </dt>
                <dd className="font-mono font-medium tabular-nums">{passId}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className={isDark ? "text-[#71717A]" : "text-[#6B7280]"}>
                  Issued
                </dt>
                <dd className="font-medium tabular-nums">{issuedDateLabel}</dd>
              </div>
              {contact.trim() && (
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <dt
                    className={`shrink-0 ${
                      isDark ? "text-[#71717A]" : "text-[#6B7280]"
                    }`}
                  >
                    Contact
                  </dt>
                  <dd className="truncate font-medium">{contact.trim()}</dd>
                </div>
              )}
            </dl>

            <div className="mt-7 flex items-end justify-between gap-3">
              <div>
                <div aria-hidden="true" className="flex h-6 items-end gap-[2px]">
                  {BARCODE_WIDTHS.map((w, idx) => (
                    <span
                      key={idx}
                      className="block h-full"
                      style={{
                        width: `${w}px`,
                        backgroundColor: isDark
                          ? "rgba(244,244,245,0.82)"
                          : "rgba(17,18,20,0.85)",
                      }}
                    />
                  ))}
                </div>
                <p className="mt-2 text-[11px] font-medium">{brand.domain}</p>
                <p
                  className={`font-mono text-[9.5px] ${
                    isDark ? "text-[#71717A]" : "text-[#6B7280]"
                  }`}
                >
                  {passId}
                </p>
              </div>

              <div
                className={`rounded-[4px] border bg-white p-1.5 ${
                  isDark ? "border-white/[0.14]" : "border-[#111214]/[0.14]"
                }`}
              >
                <svg
                  viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                  className="h-14 w-14"
                  shapeRendering="crispEdges"
                  aria-label={`${brand.domain} QR`}
                >
                  <rect
                    width={qrMatrix.length}
                    height={qrMatrix.length}
                    fill="#FFFFFF"
                  />
                  {qrMatrix.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c}
                          y={r}
                          width={1}
                          height={1}
                          fill="#09090B"
                        />
                      ) : null
                    )
                  )}
                </svg>
              </div>
            </div>
          </div>

          <div className="flex w-full max-w-[356px] flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#fafafa] px-4 text-xs font-semibold text-[#08090a] transition-colors hover:bg-white disabled:opacity-60"
            >
              {downloaded ? (
                <Check aria-hidden="true" className="h-4 w-4 text-emerald-700" />
              ) : downloading ? (
                <RefreshCw aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Download aria-hidden="true" className="h-4 w-4" />
              )}
              <span>{downloaded ? "Saved" : "Download PNG"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShow3DModal(true)}
              className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/[0.14] bg-[#121418] px-4 text-xs font-semibold text-[#fafafa] transition-colors hover:border-white/[0.28] hover:bg-[#181b22]"
            >
              <Box aria-hidden="true" className="h-4 w-4 text-[#a1a1aa]" />
              <span>3D Preview</span>
            </button>

            <button
              type="button"
              onClick={() => setPassId(generatePassId())}
              title="Regenerate ID"
              aria-label="Regenerate ID"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/[0.12] bg-[#0d0e10] text-[#a1a1aa] transition-colors hover:border-white/[0.26] hover:text-white"
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {show3DModal && (
        <Suspense fallback={null}>
          <LanyardModal
            open={show3DModal}
            onClose={() => setShow3DModal(false)}
            data={cardData}
          />
        </Suspense>
      )}
    </section>
  );
}
