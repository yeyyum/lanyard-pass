export type CardTheme = "dark" | "light";
export type CardOrientation = "vertical" | "horizontal";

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
  defaultOrientation: CardOrientation;
  dateLocale: string;
}

export const brand = {
  name: "Baseline",
  domain: "baseline.dev",
  qrUrl: "https://baseline.dev",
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
  defaultOrientation: "vertical" as CardOrientation,
  dateLocale: "en-US",
} satisfies BrandConfig;
