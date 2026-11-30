export const LACVIET_INFO = {
  brandName: "Lạc Việt EV",
  shortName: "LẠC VIỆT ELECTRIC",
  fullName: "Nền tảng Showroom Ô Tô Điện Thuần Việt Lạc Việt EV",
  hotline: "1900 26 02 88",
  email: "cskh@lacvietev.vn",
  headquarters: "Khu Công nghệ cao, TP. Thủ Đức, TP. Hồ Chí Minh",
  warrantyYears: 10,
  warrantyKm: 200000,
  chargingNetwork: "VIETCHARGE",
  chargingPortsCount: "150.000+",
};

export const VINFAST_INFO = LACVIET_INFO;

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

export const VINFAST_MODELS_PREVIEW = [
  {
    name: "Lạc Việt LV-Sport GT",
    slug: "vf-7",
    segment: "Sport Coupe",
    priceFrom: "850.000.000 ₫",
    rangeKm: 540,
    seats: 2,
    battery: "82.00 kWh",
  },
  {
    name: "Lạc Việt LV-5 SUV",
    slug: "vf-6",
    segment: "SUV 5 chỗ",
    priceFrom: "675.000.000 ₫",
    rangeKm: 440,
    seats: 5,
    battery: "59.60 kWh",
  },
  {
    name: "Lạc Việt LV-7 MPV",
    slug: "vf-9",
    segment: "MPV 7 chỗ",
    priceFrom: "1.566.000.000 ₫",
    rangeKm: 626,
    seats: 7,
    battery: "123.00 kWh",
  },
  {
    name: "Lạc Việt LV-Urban C5",
    slug: "vf-5-plus",
    segment: "Sedan đô thị",
    priceFrom: "468.000.000 ₫",
    rangeKm: 410,
    seats: 5,
    battery: "45.00 kWh",
  },
  {
    name: "Lạc Việt LV-Mini M4",
    slug: "vf-3",
    segment: "Mini 4 chỗ",
    priceFrom: "240.000.000 ₫",
    rangeKm: 235,
    seats: 4,
    battery: "18.64 kWh",
  },
  {
    name: "Lạc Việt LV-Cargo V9",
    slug: "vf-cargo",
    segment: "Van tải 900 kg",
    priceFrom: "245.000.000 ₫",
    rangeKm: 300,
    seats: 2,
    battery: "42.00 kWh",
  },
];
