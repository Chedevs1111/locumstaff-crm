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
        <svg width="26" height="26" viewBox="0 0 64 64" fill="none" strokeWidth="7" strokeLinecap="round">
          <path stroke="#ffffff" d="M10 6V13A10.5 10.5 0 0 0 31 13V6" />
          <path stroke="#ffffff" d="M20.5 24V45A12 12 0 0 0 32.5 57H37A12.5 12.5 0 0 0 49.5 44.5V42" />
          <circle stroke="#e9b63a" cx="49.5" cy="31" r="8" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
