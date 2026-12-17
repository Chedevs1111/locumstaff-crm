import { ImageResponse } from "next/og";

// The favicon: the LocumStaff mark (see src/components/brand-mark.tsx). Next.js renders
// this at build time and auto-injects <link rel="icon"> into <head>.
//
// This route takes precedence over src/app/favicon.ico, which is the
// Next.js default and can stay on disk harmlessly (or be removed).

export const runtime = "edge";
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#14534b",
          borderRadius: 6,
        }}
      >
        <svg width="24" height="24" viewBox="0 0 64 64">
          <path
            fill="#ffffff"
            d="M26 4h12a4 4 0 0 1 4 4v10.5a3.5 3.5 0 0 0-3.5 3.5v20a3.5 3.5 0 0 0 3.5 3.5V56a4 4 0 0 1-4 4H26a4 4 0 0 1-4-4V42H8a4 4 0 0 1-4-4V26a4 4 0 0 1 4-4h14V8a4 4 0 0 1 4-4Z"
          />
          <rect x="42.5" y="22" width="17.5" height="20" rx="4" fill="#e9b63a" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
