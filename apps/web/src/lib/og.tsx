import { ImageResponse } from "next/og";
import { brand } from "@qcloak/config";

export const ogSize = { width: 1200, height: 630 };
export const ogContentType = "image/png";

const t = brand.theme;

/** Brand-driven Open Graph card: the woven lattice, the hood mark, a title and an eyebrow. */
export function ogImage(opts: { title: string; eyebrow?: string; description?: string }) {
  const rows = Array.from({ length: 11 });
  const cols = Array.from({ length: 20 });
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: `radial-gradient(circle at 78% 30%, ${t.weave} 0%, ${t.ink} 62%)`,
          color: t.mist,
          padding: 72,
          position: "relative",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ position: "absolute", top: 0, right: 0, display: "flex", flexDirection: "column", opacity: 0.55 }}>
          {rows.map((_, r) => (
            <div key={r} style={{ display: "flex" }}>
              {cols.map((_, c) => {
                const lit = (r * 7 + c * 3) % 13 === 0;
                const fade = Math.max(0, 1 - (c < 10 ? (10 - c) / 10 : 0) - r / 14);
                return (
                  <div
                    key={c}
                    style={{
                      width: 30,
                      height: 30,
                      margin: 4,
                      borderRadius: 6,
                      background: lit ? t.moon : t.weave,
                      border: `1px solid ${lit ? t.moon : "#22263a"}`,
                      opacity: lit ? 0.75 * fade : fade,
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="56" height="56" viewBox="0 0 64 64">
          <path fillRule="evenodd" fill={t.moon} d="M32 4C17.6 4 9.5 15.6 9.5 30.5c0 11.2-2.6 20.6-6.5 29.5h19.2c1.7-3.8 5.4-6.2 9.8-6.2s8.1 2.4 9.8 6.2H61c-3.9-8.9-6.5-18.3-6.5-29.5C54.5 15.6 46.4 4 32 4Zm0 15.5a8.2 8.2 0 0 0-4.6 15L25.6 47h12.8l-1.8-12.5a8.2 8.2 0 0 0-4.6-15Z" />
            <path fill={t.ink} fillOpacity={0.38} d="M32 4C21 4 13.4 11 10.6 21.4 16.8 13.8 24 10.6 32 19.5 40 10.6 47.2 13.8 53.4 21.4 50.6 11 43 4 32 4Z" />
          </svg>
          <div style={{ fontSize: 40, letterSpacing: -1, fontWeight: 600 }}>{brand.name}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 900 }}>
          {opts.eyebrow ? (
            <div style={{ fontSize: 24, color: t.moon, letterSpacing: 4, textTransform: "uppercase", marginBottom: 18 }}>{opts.eyebrow}</div>
          ) : null}
          <div style={{ fontSize: opts.title.length > 40 ? 64 : 80, lineHeight: 1.05, letterSpacing: -2 }}>{opts.title}</div>
          {opts.description ? (
            <div style={{ fontSize: 28, color: t.shade, marginTop: 24, lineHeight: 1.35 }}>
              {opts.description.length > 150 ? `${opts.description.slice(0, 147)}…` : opts.description}
            </div>
          ) : null}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 22, color: t.shade }}>
          <div style={{ display: "flex" }}>{brand.tagline}</div>
          <div style={{ display: "flex", color: t.lamp }}>{brand.chain.name}</div>
        </div>
      </div>
    ),
    ogSize,
  );
}
