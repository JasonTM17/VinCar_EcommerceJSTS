"use client";

import { Card, Statistic } from "antd";

export type KpiCardProps = {
  title: string;
  value: string | number;
  loading?: boolean;
};

/** Thẻ KPI dùng chung cho các trang admin: antd Card + Statistic. */
export function KpiCard({ title, value, loading = false }: KpiCardProps) {
  return (
    <Card size="small" styles={{ body: { padding: 16 } }}>
      <Statistic
        title={title}
        value={value}
        loading={loading}
        styles={{ content: { fontSize: 20, fontWeight: 800 } }}
      />
    </Card>
  );
}
