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
        <svg width="26" height="26" viewBox="0 0 64 64" fill="none" strokeWidth="7">
          <path stroke="#ffffff" d="M42 17V15A10 10 0 0 0 22 15V37" />
          <path stroke="#ffffff" d="M22 47V49A10 10 0 0 0 42 49V27" />
          <path stroke="#e9b63a" d="M27 22H49A10 10 0 0 1 49 42H47" />
          <path stroke="#e9b63a" d="M37 42H15A10 10 0 0 1 15 22H17" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
