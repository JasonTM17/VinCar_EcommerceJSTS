"use client";

import { useState } from "react";
import { Button, Typography } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";

/**
 * Downloads a CSV report: authenticated fetch -> Blob -> object URL -> temporary <a>.
 * The filename is parsed from Content-Disposition (with a finance.csv fallback).
*/

export type CsvDownloadButtonProps = {
  path: string;
  label: string;
};

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";

/** Parses "attachment; filename=report.csv" / filename*=UTF-8''… into a file name. */
function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const utf8Match = /filename\*=(?:utf-8'')?([^;]+)/i.exec(header);
  if (utf8Match) {
    const raw = utf8Match[1]?.trim().replace(/^"|"$/g, "") ?? "";
    if (raw) {
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(header);
  const plain = plainMatch?.[1]?.trim() ?? "";
  return plain || null;
}

async function errorMessageFrom(res: Response): Promise<string> {
  const fallback = `Tải xuống thất bại (HTTP ${res.status}).`;
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object") {
      const message = (body as { message?: unknown }).message;
      if (typeof message === "string" && message) return message;
      if (Array.isArray(message) && message.every((m) => typeof m === "string") && message.length > 0) {
        return message.join(", ");
      }
    }
  } catch {
    // Not a JSON error body — fall back to the status text.
  }
  return res.statusText ? `Tải xuống thất bại (HTTP ${res.status}: ${res.statusText}).` : fallback;
}

export function CsvDownloadButton({ path, label }: CsvDownloadButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const token = localStorage.getItem(STORAGE_KEYS.token);
      const url = /^https?:\/\//i.test(path) ? path : `${API_BASE}${path}`;
      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        throw new Error(await errorMessageFrom(res));
      }
      const csv = await res.text();
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const objectUrl = URL.createObjectURL(blob);
      const fileName = fileNameFromDisposition(res.headers.get("Content-Disposition")) ?? "finance.csv";
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Give the browser a moment to latch onto the blob URL before releasing it.
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start">
      <Button
        icon={<DownloadOutlined />}
        loading={busy}
        onClick={() => {
          void download();
        }}
      >
        {busy ? "Đang tải…" : label}
      </Button>
      {error && (
        <Typography.Text type="danger" role="alert" style={{ marginTop: 4, maxWidth: 280, fontSize: 12 }}>
          {error}
        </Typography.Text>
      )}
    </span>
  );
}
