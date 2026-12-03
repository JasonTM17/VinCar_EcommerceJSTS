/** Ink for a check mark on a paint swatch. Light paints get dark ink. */
export function swatchInk(hex: string | null | undefined): "#111111" | "#ffffff" {
  const raw = (hex ?? "").trim().replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return "#ffffff";
  const red = Number.parseInt(raw.slice(0, 2), 16);
  const green = Number.parseInt(raw.slice(2, 4), 16);
  const blue = Number.parseInt(raw.slice(4, 6), 16);
  const luminance = (red * 299 + green * 587 + blue * 114) / 1000;
  return luminance > 160 ? "#111111" : "#ffffff";
}
