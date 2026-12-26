import { ImageResponse } from "next/og";
import { readFileSync } from "fs";
import { join } from "path";

export const alt = "Lạc Việt EV — Showroom Ô Tô Điện Thuần Việt";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function loadLocalImageAsDataUrl(relativePath: string): string | null {
  try {
    // OG images are prerendered at build time in the Node.js runtime, so the
    // public/ directory is readable from the project root. A fetch to
    // NEXT_PUBLIC_SITE_URL would fail during `next build` (no server up yet).
    const filePath = join(process.cwd(), "public", relativePath);
    const buffer = readFileSync(filePath);
    const ext = relativePath.split(".").pop()?.toLowerCase() ?? "png";
    const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "image/png";
    return `data:${mime};base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

export default async function OpenGraphImage() {
  // Flagship model hero cutout — transparent PNG composites cleanly over the
  // dark gradient. Falls back to a text-only layout if the file is missing.
  const carImage = loadLocalImageAsDataUrl("assets/cars/hero-transparent/lv-sport-gt.png");

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          background: "linear-gradient(135deg, #0B0B0C 0%, #0F1420 45%, #1A0A0E 100%)",
          color: "#F8FAFC",
          fontFamily: "sans-serif",
          overflow: "hidden",
        }}
      >
        {/* Ambient red glow — brand accent */}
        <div
          style={{
            position: "absolute",
            top: -200,
            right: -100,
            width: 600,
            height: 600,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(208,24,40,0.18) 0%, transparent 70%)",
            display: "flex",
          }}
        />
        {/* Ambient blue glow — secondary */}
        <div
          style={{
            position: "absolute",
            bottom: -250,
            left: -150,
            width: 700,
            height: 700,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(0,102,204,0.15) 0%, transparent 70%)",
            display: "flex",
          }}
        />
        {/* Subtle grid pattern */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)",
            backgroundSize: "60px 60px",
          }}
        />

        {/* Content */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            width: "100%",
            height: "100%",
            padding: "56px 72px",
            position: "relative",
          }}
        >
          {/* Top: brand eyebrow */}
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                background: "#D01828",
                display: "flex",
                boxShadow: "0 0 20px rgba(208,24,40,0.6)",
              }}
            />
            <div
              style={{
                fontSize: 24,
                letterSpacing: 10,
                color: "#93C5FD",
                textTransform: "uppercase",
                fontWeight: 600,
              }}
            >
              Showroom ô tô điện thuần Việt
            </div>
          </div>

          {/* Middle: title + car image */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              flex: 1,
              gap: 24,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <div
                style={{
                  fontSize: 96,
                  fontWeight: 800,
                  lineHeight: 1.05,
                  letterSpacing: -2,
                  color: "#FFFFFF",
                }}
              >
                LẠC VIỆT EV
              </div>
              {/* Red accent bar */}
              <div
                style={{
                  width: 120,
                  height: 6,
                  background: "linear-gradient(90deg, #D01828, #FF6B7A)",
                  borderRadius: 3,
                  marginTop: 20,
                  marginBottom: 24,
                  display: "flex",
                }}
              />
              <div style={{ fontSize: 30, color: "#CBD5E1", lineHeight: 1.5, maxWidth: 520, display: "flex" }}>
                Cấu hình xe 3D · Dự toán lăn bánh · Trả góp · Đặt cọc trực tuyến
              </div>
            </div>

            {/* Car hero image */}
            {carImage ? (
              <div
                style={{
                  display: "flex",
                  width: 520,
                  height: 320,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={carImage}
                  width={520}
                  height={320}
                  style={{ objectFit: "contain" }}
                />
              </div>
            ) : null}
          </div>

          {/* Bottom: feature pills */}
          <div style={{ display: "flex", gap: 14, marginTop: 8 }}>
            {["6 dòng xe điện", "Bảo hành 10 năm", "Sạc toàn quốc", "Lái thử miễn phí"].map((label) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  padding: "10px 22px",
                  borderRadius: 999,
                  border: "1px solid rgba(255,255,255,0.15)",
                  background: "rgba(255,255,255,0.05)",
                  fontSize: 20,
                  color: "#E2E8F0",
                  fontWeight: 500,
                }}
              >
                {label}
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    size,
  );
}
