import { ImageResponse } from "next/og";

export const alt = "Shareable GitHub developer profile";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const safeUsername = username.slice(0, 39);
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 64, color: "#f8fafc", background: "linear-gradient(135deg, #0f172a 0%, #123c3a 58%, #167f70 100%)" }}>
      <div style={{ display: "flex", fontSize: 24, color: "#a7f3d0", letterSpacing: 5 }}>DEVELOPER PROFILE</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", fontSize: 72, fontWeight: 700 }}>@{safeUsername}</div>
        <div style={{ display: "flex", fontSize: 30, color: "#cbd5e1" }}>Repositories · Languages · Health</div>
      </div>
      <div style={{ display: "flex", fontSize: 22, color: "#d1fae5" }}>GitHub Usersearch</div>
    </div>,
    size,
  );
}
