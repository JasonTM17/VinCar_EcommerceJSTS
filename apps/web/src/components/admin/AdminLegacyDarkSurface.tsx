"use client";

import type { ReactNode } from "react";

/**
 * Legacy bridge: sections built before the dark-glass redesign (promotions,
 * CMS block editor) still carry light-theme utility classes (bg-white,
 * text-slate-900, border-slate-200, …). Rather than rewriting every nested
 * control, this wrapper remaps those utilities to the Command dark tokens
 * inside its boundary only, so the surrounding shell stays pixel-clean.
 * New sections must be written dark-native and never need this.
 */
const overrides = `
.admin-legacy-dark-surface {
  color: #d4e4fa;
}
.admin-legacy-dark-surface .bg-white,
.admin-legacy-dark-surface .bg-slate-50,
.admin-legacy-dark-surface .bg-slate-100 {
  background-color: rgba(18, 33, 49, 0.68) !important;
}
.admin-legacy-dark-surface .text-slate-950,
.admin-legacy-dark-surface .text-slate-900,
.admin-legacy-dark-surface .text-slate-800 {
  color: #d4e4fa !important;
}
.admin-legacy-dark-surface .text-slate-700,
.admin-legacy-dark-surface .text-slate-600 {
  color: #c0c7d4 !important;
}
.admin-legacy-dark-surface .text-slate-500,
.admin-legacy-dark-surface .text-slate-400 {
  color: #8a919e !important;
}
.admin-legacy-dark-surface .border-slate-200,
.admin-legacy-dark-surface .border-slate-300,
.admin-legacy-dark-surface .border-slate-100 {
  border-color: rgba(255, 255, 255, 0.1) !important;
}
.admin-legacy-dark-surface input:not([type="checkbox"]):not([type="radio"]),
.admin-legacy-dark-surface select,
.admin-legacy-dark-surface textarea {
  background-color: rgba(10, 15, 30, 0.6) !important;
  border-color: rgba(255, 255, 255, 0.1) !important;
  color: #d4e4fa !important;
}
.admin-legacy-dark-surface input:focus,
.admin-legacy-dark-surface select:focus,
.admin-legacy-dark-surface textarea:focus {
  border-color: #3b9dff !important;
  box-shadow: 0 0 0 3px rgba(59, 157, 255, 0.2) !important;
  outline: none !important;
}
.admin-legacy-dark-surface input::placeholder,
.admin-legacy-dark-surface textarea::placeholder {
  color: #8a919e !important;
}
.admin-legacy-dark-surface .divide-slate-100 > * + *,
.admin-legacy-dark-surface .divide-slate-200 > * + * {
  border-color: rgba(255, 255, 255, 0.06) !important;
}
.admin-legacy-dark-surface .hover\:bg-slate-50:hover,
.admin-legacy-dark-surface .hover\:bg-slate-100:hover {
  background-color: rgba(255, 255, 255, 0.04) !important;
}
`;

export function AdminLegacyDarkSurface({ children }: { children: ReactNode }) {
  return (
    <div className="admin-legacy-dark-surface">
      <style dangerouslySetInnerHTML={{ __html: overrides }} />
      {children}
    </div>
  );
}
