"use client";

import type { ReactNode } from "react";
import { App, ConfigProvider, theme as antdTheme } from "antd";
import viVN from "antd/locale/vi_VN";

/**
 * antd foundation for the Stitch "Lạc Việt EV Command" admin shell.
 *
 * The dark algorithm supplies coherent derived states; these tokens pin the
 * extracted command palette (#051424 canvas, #3b9dff electric blue, glass
 * containers) while AdminVisualStyles adds the translucent/backdrop-filter
 * finish that antd's token format cannot express directly.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider
      locale={viVN}
      theme={{
        algorithm: antdTheme.darkAlgorithm,
        token: {
          colorPrimary: "#3b9dff",
          colorInfo: "#3b9dff",
          colorLink: "#a2c9ff",
          colorLinkHover: "#d4e4fa",
          colorLinkActive: "#a2c9ff",
          colorSuccess: "#34d399",
          colorWarning: "#fbbf24",
          colorError: "#ffb4ab",
          colorText: "#d4e4fa",
          colorTextSecondary: "#c0c7d4",
          colorTextTertiary: "#8a919e",
          colorTextQuaternary: "#8a919e",
          colorTextPlaceholder: "#8a919e",
          colorBgLayout: "#051424",
          colorBgContainer: "#122131",
          colorBgElevated: "#1c2b3c",
          colorBgSpotlight: "#273647",
          colorBorder: "rgba(255, 255, 255, 0.12)",
          colorBorderSecondary: "rgba(255, 255, 255, 0.08)",
          colorFill: "rgba(255, 255, 255, 0.12)",
          colorFillSecondary: "rgba(255, 255, 255, 0.08)",
          colorFillTertiary: "rgba(255, 255, 255, 0.06)",
          colorFillQuaternary: "rgba(255, 255, 255, 0.04)",
          colorSplit: "rgba(255, 255, 255, 0.08)",
          borderRadius: 8,
          borderRadiusSM: 2,
          borderRadiusLG: 12,
          controlHeight: 36,
          fontFamily: "var(--lv-font-body, 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif)",
        },
        components: {
          Button: {
            fontWeight: 600,
            primaryColor: "#001c38",
            primaryShadow: "0 12px 30px rgba(59, 157, 255, 0.2)",
            defaultColor: "#d4e4fa",
            defaultBg: "rgba(255, 255, 255, 0.04)",
            defaultBorderColor: "rgba(255, 255, 255, 0.12)",
            defaultHoverBg: "rgba(28, 43, 60, 0.72)",
            defaultHoverColor: "#d4e4fa",
            defaultHoverBorderColor: "rgba(255, 255, 255, 0.18)",
            textTextColor: "#a2c9ff",
            textTextHoverColor: "#d4e4fa",
          },
          Card: {
            headerBg: "transparent",
            headerFontSize: 15,
            headerHeight: 54,
            headerPadding: 20,
            bodyPadding: 20,
            extraColor: "#c0c7d4",
          },
          Table: {
            headerBg: "rgba(13, 28, 45, 0.88)",
            headerColor: "#c0c7d4",
            headerSplitColor: "rgba(255, 255, 255, 0.06)",
            rowHoverBg: "rgba(28, 43, 60, 0.3)",
            rowSelectedBg: "rgba(59, 157, 255, 0.14)",
            rowSelectedHoverBg: "rgba(59, 157, 255, 0.2)",
            borderColor: "rgba(255, 255, 255, 0.06)",
            footerBg: "rgba(13, 28, 45, 0.72)",
            footerColor: "#c0c7d4",
            cellPaddingBlockMD: 8,
            cellPaddingInlineMD: 16,
            headerBorderRadius: 12,
          },
          Input: {
            hoverBorderColor: "rgba(162, 201, 255, 0.55)",
            activeBorderColor: "#3b9dff",
            activeShadow: "0 0 0 3px rgba(59, 157, 255, 0.2)",
            hoverBg: "rgba(10, 15, 30, 0.72)",
            activeBg: "rgba(10, 15, 30, 0.82)",
            addonBg: "rgba(13, 28, 45, 0.9)",
          },
          Select: {
            selectorBg: "rgba(10, 15, 30, 0.6)",
            clearBg: "#1c2b3c",
            optionSelectedColor: "#a2c9ff",
            optionSelectedBg: "rgba(59, 157, 255, 0.16)",
            optionActiveBg: "rgba(59, 157, 255, 0.12)",
            hoverBorderColor: "rgba(162, 201, 255, 0.55)",
            activeBorderColor: "#3b9dff",
            activeOutlineColor: "rgba(59, 157, 255, 0.2)",
          },
          Modal: {
            headerBg: "rgba(18, 33, 49, 0.96)",
            contentBg: "rgba(18, 33, 49, 0.96)",
            footerBg: "rgba(18, 33, 49, 0.96)",
            titleColor: "#d4e4fa",
          },
          Segmented: {
            trackBg: "rgba(1, 15, 31, 0.62)",
            itemColor: "#c0c7d4",
            itemHoverColor: "#d4e4fa",
            itemHoverBg: "rgba(28, 43, 60, 0.72)",
            itemActiveBg: "rgba(28, 43, 60, 0.82)",
            itemSelectedBg: "rgba(59, 157, 255, 0.18)",
            itemSelectedColor: "#a2c9ff",
          },
        },
      }}
    >
      <App>{children}</App>
    </ConfigProvider>
  );
}
