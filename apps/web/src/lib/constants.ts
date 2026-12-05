export const LACVIET_INFO = {
  brandName: "Lạc Việt EV",
  shortName: "LẠC VIỆT ELECTRIC",
  fullName: "Nền tảng Showroom Ô Tô Điện Thuần Việt Lạc Việt EV",
  hotline: "1900 26 02 88",
  // Zalo OA deep link — the demo OA reuses the brand's own hotline number, so
  // no separate display string is needed (it would duplicate `hotline`).
  zaloOaUrl: "https://zalo.me/1900260288",
  email: "cskh@lacvietev.vn",
  headquarters: "Khu Công nghệ cao, TP. Thủ Đức, TP. Hồ Chí Minh",
  warrantyYears: 10,
  warrantyKm: 200000,
  chargingNetwork: "VIETCHARGE",
  chargingPortsCount: "150.000+",
};

export const NAV_LINKS = [
  { href: "/vehicles", label: "Các dòng xe", hasMegaMenu: true },
  { href: "/charging", label: "Sạc VIETCHARGE" },
  { href: "/services", label: "Bảo dưỡng & Hậu mãi" },
  { href: "/compare", label: "So sánh xe" },
  { href: "/on-road", label: "Dự toán lăn bánh" },
  { href: "/finance", label: "Trả góp" },
  { href: "/dealers", label: "Showroom" },
  { href: "/recommend", label: "Gợi ý chọn xe", badge: true },
] as const;
