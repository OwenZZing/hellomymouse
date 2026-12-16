import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export function GET() {
  return new ImageResponse(
    <div style={{
      display: "flex", flexDirection: "column", justifyContent: "center",
      width: "100%", height: "100%", padding: 82, color: "#f4f4f5",
      backgroundImage: "linear-gradient(115deg, #09090b 25%, #271942 100%)",
    }}>
      <div style={{ display: "flex", alignItems: "center", color: "#c4b5fd", fontSize: 30 }}>
        <svg width="96" height="96" viewBox="0 0 64 64" style={{ marginRight: 20 }}>
          <circle cx="17" cy="21" r="12" fill="#c4b5fd" />
          <circle cx="47" cy="21" r="12" fill="#c4b5fd" />
          <path d="M12 35a20 20 0 0 1 40 0c0 9-14 20-20 20S12 44 12 35Z" fill="#c4b5fd" />
          <circle cx="23" cy="33" r="3" fill="#181425" />
          <circle cx="41" cy="33" r="3" fill="#181425" />
          <path d="M27 42q5-3 10 0-5 10-10 0" fill="#181425" />
        </svg>
        hellomymouse.com
      </div>
      <div style={{ fontSize: 122, letterSpacing: -5, marginTop: 25 }}>Hellomymouse</div>
      <div style={{ fontSize: 50 }}>Research tools for graduate students</div>
      <div style={{ fontSize: 30, color: "#fcd34d", marginTop: 68 }}>Ruptis Claustris, Scientia Omnibus</div>
    </div>,
    { width: 1200, height: 630 },
  );
}
