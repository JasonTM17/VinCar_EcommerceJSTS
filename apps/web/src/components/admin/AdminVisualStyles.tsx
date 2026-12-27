"use client";

/**
 * Stitch "Lạc Việt EV Command" visual layer, scoped to /admin.
 *
 * The tokens are intentionally plain CSS rather than a parallel Tailwind theme:
 * they are the extracted contract from plans/vibe-teamlead/stitch-admin-cockpit.html
 * and need to reach both bespoke Tailwind markup and antd's generated classes.
 */
const ADMIN_COMMAND_CSS = `
.admin-command {
  color-scheme: dark;
  --admin-surface: #051424;
  --admin-container-lowest: #010f1f;
  --admin-container-low: #0d1c2d;
  --admin-container: #122131;
  --admin-container-high: #1c2b3c;
  --admin-container-highest: #273647;
  --admin-primary-container: #3b9dff;
  --admin-secondary-container: #0066cc;
  --admin-primary: #a2c9ff;
  --admin-on-surface: #d4e4fa;
  --admin-on-surface-variant: #c0c7d4;
  --admin-outline: #8a919e;
  --admin-outline-variant: #404752;
  --admin-error: #ffb4ab;
  background: var(--admin-surface);
  color: var(--admin-on-surface);
  font-family: var(--lv-font-body, 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  font-feature-settings: 'tnum' on, 'lnum' on;
  font-variant-numeric: lining-nums tabular-nums;
  text-rendering: optimizeLegibility;
}

.admin-command ::selection {
  background: rgba(59, 157, 255, 0.3);
  color: var(--admin-on-surface);
}

.admin-ambient-mesh {
  background-image:
    radial-gradient(ellipse 75% 45% at 65% -10%, rgba(59, 157, 255, 0.14), transparent 70%),
    radial-gradient(ellipse 50% 40% at 15% 15%, rgba(0, 102, 204, 0.1), transparent 65%);
  background-attachment: fixed;
}

.admin-glass-card {
  background: rgba(18, 33, 49, 0.68);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: 0 24px 70px rgba(1, 15, 31, 0.16);
  transition: border-color 180ms ease, box-shadow 180ms ease, background 180ms ease;
}

.admin-glass-card:hover {
  border-color: rgba(255, 255, 255, 0.14);
}

.admin-nav-active-glow {
  background: linear-gradient(90deg, rgba(59, 157, 255, 0.16) 0%, rgba(59, 157, 255, 0.03) 100%);
  box-shadow: inset 2px 0 0 #3b9dff, 0 0 18px rgba(59, 157, 255, 0.12);
}

.admin-custom-scrollbar {
  scrollbar-width: thin;
  scrollbar-color: rgba(138, 145, 158, 0.28) transparent;
}
.admin-custom-scrollbar::-webkit-scrollbar {
  width: 5px;
  height: 5px;
}
.admin-custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.admin-custom-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(138, 145, 158, 0.25);
  border-radius: 999px;
}

.admin-shell-search {
  min-height: 40px;
  width: 100%;
  border-radius: 12px;
  border: 1px solid rgba(64, 71, 82, 0.48);
  background: rgba(1, 15, 31, 0.7);
  color: var(--admin-on-surface);
  font-size: 13px;
  line-height: 18px;
  outline: none;
  transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease;
}
.admin-shell-search::placeholder {
  color: var(--admin-outline);
}
.admin-shell-search:focus {
  border-color: var(--admin-primary-container);
  box-shadow: 0 0 0 3px rgba(59, 157, 255, 0.2);
  background: rgba(1, 15, 31, 0.86);
}
.admin-shell-search:focus-visible {
  outline: 2px solid var(--admin-primary-container);
  outline-offset: 2px;
}

.admin-icon-button,
.admin-ghost-button,
.admin-primary-button {
  min-height: 40px;
  border-radius: 12px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px solid transparent;
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  letter-spacing: 0.02em;
  transition: background 160ms ease, border-color 160ms ease, color 160ms ease, opacity 160ms ease, box-shadow 160ms ease;
}
/* Icon-only controls are the 44x44 keyboard/touch targets; the text buttons
   above stay at 40 because they carry a label. */
.admin-icon-button {
  width: 44px;
  min-height: 44px;
  color: var(--admin-on-surface-variant);
  background: transparent;
}
.admin-icon-button:hover {
  color: var(--admin-on-surface);
  background: rgba(28, 43, 60, 0.58);
}
.admin-ghost-button {
  display: inline-flex;
  padding: 0 16px;
  color: var(--admin-on-surface);
  background: rgba(255, 255, 255, 0.04);
  border-color: rgba(255, 255, 255, 0.12);
}
.admin-ghost-button:hover {
  background: rgba(28, 43, 60, 0.72);
  border-color: rgba(255, 255, 255, 0.18);
}
.admin-primary-button {
  display: inline-flex;
  padding: 0 16px;
  color: #001c38;
  background: linear-gradient(90deg, #3b9dff 0%, #0066cc 100%);
  box-shadow: 0 12px 30px rgba(59, 157, 255, 0.2);
}
.admin-primary-button:hover {
  opacity: 0.94;
  box-shadow: 0 14px 34px rgba(59, 157, 255, 0.26);
}

.admin-status-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  max-width: 100%;
  border-radius: 999px;
  border: 1px solid;
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 500;
  line-height: 14px;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.admin-status-chip__dot {
  width: 6px;
  height: 6px;
  flex: 0 0 6px;
  border-radius: 999px;
  box-shadow: 0 0 10px currentColor;
}

.admin-kpi-value {
  font-size: clamp(19px, 1.55vw, 28px);
  line-height: 1.25;
  letter-spacing: -0.02em;
  font-weight: 600;
  color: var(--admin-on-surface);
  font-variant-numeric: lining-nums tabular-nums;
  /* Tiền Việt dài hơn bề ngang thẻ ở 6 cột: cho phép xuống dòng thay vì tràn
     sang thẻ bên cạnh. Số vẫn giữ nhóm chữ số, chỉ ngắt khi thật sự cần. */
  white-space: normal;
  overflow-wrap: anywhere;
}

/* antd composition layer — tokens in Providers.tsx set the base theme; these
   rules add glass, hairlines, density and portal finishes that CSS-in-JS tokens
   cannot express (notably translucency + backdrop blur). */
.admin-command .ant-card {
  background: rgba(18, 33, 49, 0.68);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  color: var(--admin-on-surface);
  box-shadow: 0 24px 70px rgba(1, 15, 31, 0.14);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
.admin-command .ant-card:hover {
  border-color: rgba(255, 255, 255, 0.14);
}
.admin-command .ant-card .ant-card-head {
  min-height: 54px;
  padding: 0 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: transparent;
  color: var(--admin-on-surface);
}
.admin-command .ant-card .ant-card-head-title {
  color: var(--admin-on-surface);
  font-size: 15px;
  font-weight: 600;
  line-height: 22px;
}
.admin-command .ant-card .ant-card-extra {
  color: var(--admin-on-surface-variant);
}
.admin-command .ant-card .ant-card-body {
  color: var(--admin-on-surface);
}
.admin-command .ant-card-small .ant-card-head {
  min-height: 44px;
  padding-inline: 16px;
}
@media (max-width: 640px) {
  .admin-command .ant-card .ant-card-head {
    min-height: 0;
    padding-block: 14px;
  }
  .admin-command .ant-card .ant-card-head-wrapper {
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .admin-command .ant-card .ant-card-head-title {
    flex: 1 0 100%;
    padding-block: 0;
  }
  .admin-command .ant-card .ant-card-extra {
    margin-inline-start: 0;
    padding-block: 0;
  }
}
.admin-command .ant-typography {
  color: inherit;
}
/* Page titles now use h2 and section subheads h3 for a sequential outline
   under the shell's h1; keep the compact command-centre type scale. */
.admin-command h2.ant-typography {
  font-size: 24px;
  line-height: 32px;
}
.admin-command h3.ant-typography {
  font-size: 16px;
  line-height: 24px;
}
.admin-command .ant-statistic-title {
  color: var(--admin-on-surface-variant);
  font-size: 12px;
  letter-spacing: 0.02em;
}
.admin-command .ant-statistic-content {
  color: var(--admin-on-surface);
  font-variant-numeric: lining-nums tabular-nums;
}

.admin-command .ant-btn {
  border-radius: 10px;
  font-weight: 600;
  box-shadow: none;
}
.admin-command .ant-btn-default:not(:disabled) {
  color: var(--admin-on-surface);
  background: rgba(255, 255, 255, 0.04);
  border-color: rgba(255, 255, 255, 0.12);
}
.admin-command .ant-btn-default:not(:disabled):hover {
  color: var(--admin-on-surface) !important;
  background: rgba(28, 43, 60, 0.72) !important;
  border-color: rgba(255, 255, 255, 0.18) !important;
}
.admin-command .ant-btn-primary:not(:disabled) {
  color: #001c38 !important;
  background: linear-gradient(90deg, #3b9dff 0%, #0066cc 100%);
  border-color: transparent;
  box-shadow: 0 12px 30px rgba(59, 157, 255, 0.2);
}
.admin-command .ant-btn-primary:not(:disabled):hover {
  color: #001c38 !important;
  background: linear-gradient(90deg, #55abff 0%, #0a73d9 100%) !important;
  border-color: transparent !important;
}
.admin-command .ant-btn-text:not(:disabled),
.admin-command .ant-btn-link:not(:disabled) {
  color: var(--admin-primary);
}
.admin-command .ant-btn-text:not(:disabled):hover,
.admin-command .ant-btn-link:not(:disabled):hover {
  color: var(--admin-on-surface) !important;
  background: rgba(28, 43, 60, 0.58) !important;
}

.admin-command .ant-input,
.admin-command .ant-input-affix-wrapper,
.admin-command .ant-input-number,
.admin-command .ant-select .ant-select-selector {
  background: rgba(10, 15, 30, 0.6) !important;
  border-color: rgba(64, 71, 82, 0.52) !important;
  color: var(--admin-on-surface) !important;
  border-radius: 10px !important;
}
.admin-command .ant-input::placeholder,
.admin-command .ant-input-affix-wrapper input::placeholder {
  color: var(--admin-outline) !important;
}
.admin-command .ant-input:hover,
.admin-command .ant-input-affix-wrapper:hover,
.admin-command .ant-input-number:hover,
.admin-command .ant-select:hover .ant-select-selector {
  border-color: rgba(162, 201, 255, 0.55) !important;
}
.admin-command .ant-input:focus,
.admin-command .ant-input-affix-wrapper-focused,
.admin-command .ant-input-number-focused,
.admin-command .ant-select-focused .ant-select-selector {
  border-color: var(--admin-primary-container) !important;
  box-shadow: 0 0 0 3px rgba(59, 157, 255, 0.2) !important;
}
.admin-command .ant-input,
.admin-command .ant-input-number-input,
.admin-command .ant-select-selection-item,
.admin-command .ant-select-selection-placeholder {
  color: var(--admin-on-surface) !important;
}
.admin-command .ant-select-selection-placeholder {
  color: var(--admin-outline) !important;
}
.admin-command .ant-select-arrow,
.admin-command .ant-input-number-handler-wrap {
  color: var(--admin-outline);
}
.admin-command .ant-form-item-label > label {
  color: var(--admin-on-surface-variant);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.02em;
}
.admin-command .ant-segmented {
  background: rgba(1, 15, 31, 0.62);
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: var(--admin-on-surface-variant);
}
.admin-command .ant-segmented-item {
  color: var(--admin-on-surface-variant);
}
.admin-command .ant-segmented-item-selected {
  background: rgba(59, 157, 255, 0.18);
  color: var(--admin-primary);
  box-shadow: inset 0 0 0 1px rgba(59, 157, 255, 0.2);
}
.admin-command .ant-progress-inner {
  background-color: var(--admin-container-highest) !important;
}
.admin-command .ant-progress-text {
  color: var(--admin-on-surface-variant) !important;
}
/* antd's white switch label fails contrast on the blue/grey track; the dark
   ink matches the primary button treatment and passes AA on both states. */
.admin-command .ant-switch .ant-switch-inner,
.admin-command .ant-switch .ant-switch-inner-checked,
.admin-command .ant-switch .ant-switch-inner-unchecked {
  color: #001c38 !important;
  font-weight: 700;
}

.admin-command .ant-table-wrapper .ant-table,
.admin-command .ant-table-wrapper .ant-table-container,
.admin-command .ant-table-wrapper .ant-table-content,
.admin-command .ant-table-wrapper .ant-table-body {
  background: transparent !important;
  color: var(--admin-on-surface);
}
.admin-command .ant-table-wrapper .ant-table {
  font-size: 14px;
  line-height: 20px;
}
.admin-command .ant-table-wrapper .ant-table-thead > tr > th,
.admin-command .ant-table-wrapper .ant-table-thead > tr > td {
  background: rgba(13, 28, 45, 0.88) !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12) !important;
  color: var(--admin-on-surface-variant) !important;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.04em;
  line-height: 14px;
  text-transform: uppercase;
}
.admin-command .ant-table-wrapper .ant-table-tbody > tr > td {
  height: 52px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06) !important;
  color: var(--admin-on-surface);
  background: transparent;
}
.admin-command .ant-table-wrapper .ant-table-tbody > tr:hover > td,
.admin-command .ant-table-wrapper .ant-table-tbody > tr.ant-table-row:hover > td {
  background: rgba(28, 43, 60, 0.3) !important;
}
.admin-command .ant-table-wrapper .ant-table-tbody > tr:last-child > td {
  border-bottom-color: transparent !important;
}
.admin-command .ant-table-wrapper .ant-table-cell-fix-left,
.admin-command .ant-table-wrapper .ant-table-cell-fix-right {
  background: #122131 !important;
}
.admin-command .ant-table-wrapper .ant-table-pagination.ant-pagination {
  color: var(--admin-on-surface-variant);
}
.admin-command .ant-pagination .ant-pagination-item,
.admin-command .ant-pagination .ant-pagination-prev,
.admin-command .ant-pagination .ant-pagination-next {
  background: rgba(1, 15, 31, 0.48);
  border-color: rgba(255, 255, 255, 0.1);
}
.admin-command .ant-pagination .ant-pagination-item a,
.admin-command .ant-pagination .ant-pagination-item-link {
  color: var(--admin-on-surface-variant) !important;
}
.admin-command .ant-pagination .ant-pagination-item-active {
  border-color: rgba(59, 157, 255, 0.55);
  background: rgba(59, 157, 255, 0.14);
}
.admin-command .ant-pagination .ant-pagination-item-active a {
  color: var(--admin-primary) !important;
}
.admin-command .ant-empty-description {
  color: var(--admin-on-surface-variant) !important;
}
.admin-command .ant-empty-image svg .ant-empty-img-simple-path {
  fill: var(--admin-container-highest);
}

@media (max-width: 767px) {
  .admin-command .ant-table-wrapper .ant-table-thead > tr > th:first-child,
  .admin-command .ant-table-wrapper .ant-table-tbody > tr > td:first-child {
    position: sticky;
    left: 0;
    z-index: 4;
    box-shadow: 1px 0 0 rgba(255, 255, 255, 0.08);
  }
  .admin-command .ant-table-wrapper .ant-table-thead > tr > th:first-child {
    background: #0d1c2d !important;
  }
  .admin-command .ant-table-wrapper .ant-table-tbody > tr > td:first-child {
    background: #122131 !important;
  }
}

/* antd portals (select dropdowns, modal, messages) mount outside .admin-command. */
.ant-select-dropdown,
.ant-select-dropdown .ant-select-item,
.ant-modal .ant-modal-content,
.ant-modal .ant-modal-header,
.ant-modal .ant-modal-body,
.ant-modal .ant-modal-footer,
.ant-message .ant-message-notice-content,
.ant-notification .ant-notification-notice {
  color-scheme: dark;
}
.ant-select-dropdown {
  background: rgba(28, 43, 60, 0.98) !important;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  box-shadow: 0 24px 70px rgba(1, 15, 31, 0.45);
  backdrop-filter: blur(14px);
}
.ant-select-dropdown .ant-select-item {
  color: #d4e4fa;
}
.ant-select-dropdown .ant-select-item-option-active:not(.ant-select-item-option-disabled),
.ant-select-dropdown .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
  background: rgba(59, 157, 255, 0.16) !important;
  color: #a2c9ff !important;
}
.ant-modal .ant-modal-content {
  overflow: hidden;
  background: rgba(18, 33, 49, 0.96) !important;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  box-shadow: 0 28px 90px rgba(1, 15, 31, 0.58);
  backdrop-filter: blur(16px);
}
.ant-modal .ant-modal-header {
  background: transparent !important;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.ant-modal .ant-modal-title,
.ant-modal .ant-modal-close,
.ant-modal .ant-modal-body,
.ant-modal .ant-modal-footer {
  color: #d4e4fa !important;
}
.ant-modal .ant-modal-footer {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.ant-modal-mask {
  background: rgba(1, 15, 31, 0.78) !important;
  backdrop-filter: blur(4px);
}

.admin-command a:focus-visible,
.admin-command button:focus-visible,
.admin-command input:focus-visible,
.admin-command select:focus-visible,
.admin-command [tabindex]:not([tabindex="-1"]):focus-visible {
  outline: 2px solid #3b9dff;
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .admin-command,
  .admin-command *,
  .admin-command *::before,
  .admin-command *::after {
    scroll-behavior: auto !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
`;

export function AdminVisualStyles() {
  return <style id="admin-command-visual-styles" dangerouslySetInnerHTML={{ __html: ADMIN_COMMAND_CSS }} />;
}
