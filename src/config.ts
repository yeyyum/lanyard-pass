export type CardTheme = "dark" | "light";

export interface BrandConfig {
  name: string;
  domain: string;
  qrUrl: string;
  contactEmail: string;
  idPrefix: string;
  cardLabel: string;
  defaultHolderName: string;
  roles: readonly string[];
  defaultRole: string;
  logoDark: string;
  logoLight: string;
  lanyardText: string;
  defaultTheme: CardTheme;
  dateLocale: string;
}

export const brand = {
  name: "Baseline",
  domain: "baseline.dev",
  qrUrl: "https://baseline.dev", // Up to 42 UTF-8 bytes (QR Version 2-M / 3-M)
  contactEmail: "hello@baseline.dev",
  idPrefix: "BSL",
  cardLabel: "ID CARD",
  defaultHolderName: "Alex Mercer",
  roles: ["Junior Developer", "Developer", "Senior Developer"] as const,
  defaultRole: "Developer",
  logoDark: "/logo-dark.svg",
  logoLight: "/logo-light.svg",
  lanyardText: "Baseline",
  defaultTheme: "dark" as CardTheme,
  dateLocale: "en-US",
} satisfies BrandConfig;
