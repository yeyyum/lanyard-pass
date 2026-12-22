import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Box,
  Check,
  CreditCard,
  Download,
  Moon,
  RectangleVertical,
  RefreshCw,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { brand, type CardOrientation, type CardTheme } from "../config";
import {
  downloadCardPng,
  generatePassId,
  getIssuedDateLabel,
  type CardData,
} from "../lib/cardRenderer";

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
  const [orientation, setOrientation] = useState<CardOrientation>(
    brand.defaultOrientation
  );
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [passId, setPassId] = useState<string>(() => generatePassId());
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [show3DModal, setShow3DModal] = useState(false);

  const issuedDateLabel = useMemo(() => getIssuedDateLabel(), []);
  const isDark = theme === "dark";
  const isHorizontal = orientation === "horizontal";

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(brand.qrUrl, {
      width: 120,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#09090b", light: "#ffffff" },
    }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, []);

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
      orientation,
    }),
    [
      fullName,
      handle,
      role,
      contact,
      passId,
      issuedDateLabel,
      photoDataUrl,
      theme,
      orientation,
    ]
  );

  const handlePhotoFile = (file: File | null | undefined) => {
    setUploadError(null);
    if (!file) return;
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setUploadError("PNG, JPG, or WebP only");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("Max 5MB");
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
  const previewWidth = isHorizontal ? "max-w-md" : "max-w-sm";

  return (
    <section>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-zinc-50 sm:text-3xl">
          ID Card Studio
        </h1>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-zinc-400">
          Customize the card, preview it in 3D, or export a 2x PNG.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 rounded-2xl border border-zinc-800 bg-zinc-900 p-6 sm:p-7 lg:col-span-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="card-fullname"
                className="block text-xs font-medium text-zinc-300"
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
                className="mt-1.5 h-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-50 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="card-handle"
                className="block text-xs font-medium text-zinc-300"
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
                className="mt-1.5 h-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-50 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-300">Role</span>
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
                        ? "border-zinc-50 bg-zinc-50 text-zinc-950"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-50"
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
              className="block text-xs font-medium text-zinc-300"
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
              className="mt-1.5 h-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 text-sm text-zinc-50 placeholder:text-zinc-600 focus:border-zinc-500 focus:outline-none"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-300">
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
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-4 text-xs font-medium text-zinc-50 transition-colors hover:border-zinc-500 hover:bg-zinc-800"
              >
                <Upload className="h-3.5 w-3.5" />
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
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 px-3 text-xs text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Use Logo</span>
                </button>
              )}
            </div>
            {uploadError && (
              <p className="mt-2 text-xs text-rose-400">{uploadError}</p>
            )}
            <p className="mt-2 text-xs text-zinc-500">
              Uses the default logo if empty.
            </p>
          </div>

          <div className="space-y-3 border-t border-zinc-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-zinc-300">
                Card Layout
              </span>
              <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-1">
                <button
                  type="button"
                  onClick={() => setOrientation("vertical")}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    !isHorizontal
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <RectangleVertical className="h-3.5 w-3.5" />
                  <span>Vertical</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation("horizontal")}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    isHorizontal
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>Horizontal</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-zinc-300">
                Card Surface
              </span>
              <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-1">
                <button
                  type="button"
                  onClick={() => setTheme("dark")}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    isDark
                      ? "bg-zinc-800 text-zinc-50"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>Matte Black</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme("light")}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                    !isDark
                      ? "bg-zinc-50 text-zinc-950"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>Matte White</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-5 lg:col-span-6">
          {isHorizontal ? (
            <div
              className={`flex w-full ${previewWidth} select-none flex-col rounded-xl border px-5 pt-3.5 pb-5 shadow-2xl ${
                isDark
                  ? "border-zinc-700 bg-zinc-900 text-zinc-100"
                  : "border-zinc-300 bg-zinc-50 text-zinc-900"
              }`}
            >
              <div
                className={`mx-auto h-1.5 w-10 rounded-full border ${
                  isDark
                    ? "border-zinc-700 bg-zinc-950"
                    : "border-zinc-300 bg-zinc-300"
                }`}
              />

              <div
                className={`mt-3 flex items-center justify-between border-b pb-2.5 ${
                  isDark ? "border-zinc-800" : "border-zinc-200"
                }`}
              >
                <div className="flex items-center gap-2">
                  <img src={activeLogo} alt={brand.name} className="h-4 w-4" />
                  <span className="text-sm font-semibold tracking-tight">
                    {brand.name}
                  </span>
                </div>
                <span className="text-xs font-medium tracking-wider text-zinc-500">
                  {brand.cardLabel}
                </span>
              </div>

              <div className="mt-4 flex items-start gap-4">
                <div
                  className={`flex h-28 w-24 shrink-0 items-center justify-center overflow-hidden rounded-md border ${
                    isDark
                      ? "border-zinc-800 bg-zinc-950"
                      : "border-zinc-200 bg-zinc-100"
                  }`}
                >
                  {photoDataUrl ? (
                    <img
                      src={photoDataUrl}
                      alt={displayName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <img
                      src={activeLogo}
                      alt={brand.name}
                      className="h-11 w-11"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-semibold leading-tight tracking-tight">
                    {displayName}
                  </p>
                  <p
                    className={`mt-0.5 text-xs ${
                      isDark ? "text-zinc-400" : "text-zinc-600"
                    }`}
                  >
                    {role}
                  </p>
                  {cleanHandle && (
                    <p className="mt-0.5 truncate text-xs text-zinc-500">
                      @{cleanHandle}
                    </p>
                  )}

                  <div
                    className={`mt-2.5 divide-y border-y text-xs ${
                      isDark
                        ? "divide-zinc-800 border-zinc-800"
                        : "divide-zinc-200 border-zinc-200"
                    }`}
                  >
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-zinc-500">ID No</span>
                      <span className="font-mono font-medium">{passId}</span>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-zinc-500">Issued</span>
                      <span className="font-medium">{issuedDateLabel}</span>
                    </div>
                    {contact.trim() && (
                      <div className="flex items-center justify-between gap-2 py-1.5">
                        <span className="shrink-0 text-zinc-500">Contact</span>
                        <span className="truncate font-medium">
                          {contact.trim()}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-end justify-between gap-3">
                <div>
                  <div className="flex h-5 items-end gap-0.5">
                    {BARCODE_WIDTHS.map((w, idx) => (
                      <span
                        key={idx}
                        className={`block h-full ${
                          isDark ? "bg-zinc-200" : "bg-zinc-900"
                        }`}
                        style={{ width: `${w}px` }}
                      />
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs font-medium">{brand.domain}</p>
                  <p className="font-mono text-xs text-zinc-500">{passId}</p>
                </div>

                <div
                  className={`rounded border bg-white p-1 ${
                    isDark ? "border-zinc-700" : "border-zinc-300"
                  }`}
                >
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="QR code" className="h-12 w-12" />
                  ) : (
                    <div className="h-12 w-12" />
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`flex w-full ${previewWidth} select-none flex-col rounded-xl border px-7 pt-4 pb-7 shadow-2xl ${
                isDark
                  ? "border-zinc-700 bg-zinc-900 text-zinc-100"
                  : "border-zinc-300 bg-zinc-50 text-zinc-900"
              }`}
            >
              <div
                className={`mx-auto h-2 w-12 rounded-full border ${
                  isDark
                    ? "border-zinc-700 bg-zinc-950"
                    : "border-zinc-300 bg-zinc-300"
                }`}
              />

              <div
                className={`mt-5 flex items-center justify-between border-b pb-3.5 ${
                  isDark ? "border-zinc-800" : "border-zinc-200"
                }`}
              >
                <div className="flex items-center gap-2">
                  <img src={activeLogo} alt={brand.name} className="h-5 w-5" />
                  <span className="text-sm font-semibold tracking-tight">
                    {brand.name}
                  </span>
                </div>
                <span className="text-xs font-medium tracking-wider text-zinc-500">
                  {brand.cardLabel}
                </span>
              </div>

              <div
                className={`mx-auto mt-6 flex h-32 w-28 items-center justify-center overflow-hidden rounded-md border ${
                  isDark
                    ? "border-zinc-800 bg-zinc-950"
                    : "border-zinc-200 bg-zinc-100"
                }`}
              >
                {photoDataUrl ? (
                  <img
                    src={photoDataUrl}
                    alt={displayName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src={activeLogo}
                    alt={brand.name}
                    className="h-14 w-14"
                  />
                )}
              </div>

              <div className="mt-6">
                <p className="truncate text-xl font-semibold leading-tight tracking-tight">
                  {displayName}
                </p>
                <p
                  className={`mt-1 text-sm ${
                    isDark ? "text-zinc-400" : "text-zinc-600"
                  }`}
                >
                  {role}
                </p>
                {cleanHandle && (
                  <p className="mt-0.5 truncate text-xs text-zinc-500">
                    @{cleanHandle}
                  </p>
                )}
              </div>

              <div
                className={`mt-5 divide-y border-y text-xs ${
                  isDark
                    ? "divide-zinc-800 border-zinc-800"
                    : "divide-zinc-200 border-zinc-200"
                }`}
              >
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-zinc-500">ID No</span>
                  <span className="font-mono font-medium">{passId}</span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-zinc-500">Issued</span>
                  <span className="font-medium">{issuedDateLabel}</span>
                </div>
                {contact.trim() && (
                  <div className="flex items-center justify-between gap-2 py-2.5">
                    <span className="shrink-0 text-zinc-500">Contact</span>
                    <span className="truncate font-medium">
                      {contact.trim()}
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-7 flex items-end justify-between gap-3">
                <div>
                  <div className="flex h-6 items-end gap-0.5">
                    {BARCODE_WIDTHS.map((w, idx) => (
                      <span
                        key={idx}
                        className={`block h-full ${
                          isDark ? "bg-zinc-200" : "bg-zinc-900"
                        }`}
                        style={{ width: `${w}px` }}
                      />
                    ))}
                  </div>
                  <p className="mt-2 text-xs font-medium">{brand.domain}</p>
                  <p className="font-mono text-xs text-zinc-500">{passId}</p>
                </div>

                <div
                  className={`rounded border bg-white p-1.5 ${
                    isDark ? "border-zinc-700" : "border-zinc-300"
                  }`}
                >
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt="QR code" className="h-14 w-14" />
                  ) : (
                    <div className="h-14 w-14" />
                  )}
                </div>
              </div>
            </div>
          )}

          <div
            className={`flex w-full ${previewWidth} flex-wrap items-center gap-2.5`}
          >
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-zinc-50 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
            >
              {downloaded ? (
                <Check className="h-4 w-4 text-emerald-700" />
              ) : downloading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>{downloaded ? "Saved" : "Download PNG"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShow3DModal(true)}
              className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-xs font-semibold text-zinc-50 transition-colors hover:border-zinc-500 hover:bg-zinc-800"
            >
              <Box className="h-4 w-4 text-zinc-400" />
              <span>3D Preview</span>
            </button>

            <button
              type="button"
              onClick={() => setPassId(generatePassId())}
              title="Regenerate ID"
              aria-label="Regenerate ID"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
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
