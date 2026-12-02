import { ImageResponse } from "next/og";

export const alt = "Lạc Việt EV — Showroom Ô Tô Điện Thuần Việt";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #0B0B0C 0%, #101828 60%, #003F87 100%)",
          color: "#F8FAFC",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 20,
              height: 20,
              borderRadius: "50%",
              background: "#0066CC",
              display: "flex",
            }}
          />
          <div style={{ fontSize: 30, letterSpacing: 8, color: "#93C5FD", textTransform: "uppercase" }}>
            Showroom ô tô điện thuần Việt
          </div>
        </div>
        <div style={{ fontSize: 110, fontWeight: 700, marginTop: 28 }}>LẠC VIỆT EV</div>
        <div style={{ fontSize: 34, color: "#CBD5E1", marginTop: 20 }}>
          Cấu hình xe · Dự toán lăn bánh · Trả góp · Đặt cọc trực tuyến
        </div>
      </div>
    ),
    size,
  );
}
