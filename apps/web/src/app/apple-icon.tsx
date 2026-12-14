import { ImageResponse } from "next/og";
import { brand } from "@qcloak/config";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  const t = brand.theme;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: t.ink }}>
        <svg width="124" height="124" viewBox="0 0 64 64">
          <path fillRule="evenodd" fill={t.moon} d="M32 4C17.6 4 9.5 15.6 9.5 30.5c0 11.2-2.6 20.6-6.5 29.5h19.2c1.7-3.8 5.4-6.2 9.8-6.2s8.1 2.4 9.8 6.2H61c-3.9-8.9-6.5-18.3-6.5-29.5C54.5 15.6 46.4 4 32 4Zm0 15.5a8.2 8.2 0 0 0-4.6 15L25.6 47h12.8l-1.8-12.5a8.2 8.2 0 0 0-4.6-15Z" />
            <path fill={t.ink} fillOpacity={0.38} d="M32 4C21 4 13.4 11 10.6 21.4 16.8 13.8 24 10.6 32 19.5 40 10.6 47.2 13.8 53.4 21.4 50.6 11 43 4 32 4Z" />
        </svg>
      </div>
    ),
    size,
  );
}
