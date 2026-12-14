import type { Metadata, Viewport } from "next";
import { Fraunces, Manrope, IBM_Plex_Mono } from "next/font/google";
import { brand, copy } from "@qcloak/config";
import { siteUrl } from "@/env";
import { themeBootScript } from "@/lib/prefs";
import { Toaster } from "@/components/ui/toast";
import { AudioLifecycle } from "@/components/shell/AudioLifecycle";
import { twitterHandle } from "@/lib/meta";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-fraunces",
  axes: ["opsz", "SOFT"],
  style: ["normal", "italic"],
});
const manrope = Manrope({ subsets: ["latin"], display: "swap", variable: "--font-manrope" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], display: "swap", weight: ["400", "500"], variable: "--font-plex-mono" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: `${brand.name}: ${brand.tagline}`, template: `%s` },
  description: copy.meta.description,
  applicationName: brand.name,
  alternates: { canonical: "/" },
  twitter: { site: twitterHandle, creator: twitterHandle, card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: brand.theme.ink,
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="cloak"
      suppressHydrationWarning
      className={`${fraunces.variable} ${manrope.variable} ${plex.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="bg-ink text-mist antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-moon focus:px-4 focus:py-2 focus:text-moon-ink"
        >
          {copy.nav.skip}
        </a>
        <AudioLifecycle />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
