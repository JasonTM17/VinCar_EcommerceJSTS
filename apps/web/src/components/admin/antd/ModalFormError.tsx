"use client";

import { Alert } from "antd";

/**
 * Save error rendered inside an open Modal.
 *
 * The admin money forms report failures through one page-level `<Alert>`, which
 * sits behind the Modal mask: pressing "Lưu" with a missing field or a rejected
 * save looked like a button that does nothing. Rendering the same message in
 * the dialog body — with `role="alert"` so it is announced, not only painted —
 * is the smallest change that makes the failure visible and accessible.
 *
 * `message` is the page's existing error state, so nothing about the request,
 * the copy or the retry path changes.
 */
export function ModalFormError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <Alert
      role="alert"
      type="error"
      showIcon
      title={message}
      style={{ marginBottom: 12 }}
    />
  );
}
