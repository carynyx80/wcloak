export const brand = {
  name: "Qcloak",
  ticker: "$QCLOAK",
  tagline: "Pull a cloak over your keys.",
  domain: process.env.NEXT_PUBLIC_SITE_URL ?? "",
  links: { x: "https://x.com/qcloakx", github: "https://github.com/carynyx80/wcloak", docs: "/docs" },
  logo: { mark: "/brand/qcloak-mark-transparent.png", markOnInk: "/brand/qcloak-mark.png", og: "/brand/og.png" },
  theme: {
    ink: "#07080c",
    weave: "#0f1118",
    mist: "#ece9f3",
    shade: "#8e8a9f",
    moon: "#6ff0d2",
    ember: "#ff5a6e",
    lamp: "#f3c56b",
    fonts: { display: "Fraunces", ui: "Manrope", mono: "IBM Plex Mono" },
  },
  chain: { id: 4663, testnetId: 46630, name: "Robinhood Chain" },
  audit: { reportUrl: null as string | null },
} as const;

export type Brand = typeof brand;

/** Link to a file in the public source repository. */
export function sourceLink(path: string, line?: number): string {
  const base = `${brand.links.github}/blob/main/${path}`;
  return line ? `${base}#L${line}` : base;
}
