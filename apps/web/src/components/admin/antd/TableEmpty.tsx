"use client";

import { Empty, Space, Typography } from "antd";

export type TableEmptyProps = {
  title: string;
  hint?: string;
};

/**
 * Trạng thái rỗng dùng chung cho các bảng & khu vực admin — thay cho
 * finance-ui/EmptyState (EmptyRow) cũ: không bao giờ để bảng trống trơn.
 */
export function TableEmpty({ title, hint }: TableEmptyProps) {
  return (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={
        <Space orientation="vertical" size={0}>
          <Typography.Text strong>{title}</Typography.Text>
          {hint ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {hint}
            </Typography.Text>
          ) : null}
        </Space>
      }
    />
  );
}
