"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";

type LeadResponse = {
  status?: string;
  already?: boolean;
};

type LeadBody = {
  name: string;
  phone: string;
  consent: true;
  email?: string;
  message?: string;
  modelSlug?: string;
  sessionId?: string;
};

export type ChatLeadFormProps = {
  modelSlug: string | null;
  sessionId: string | null;
  /** True while the form panel is actually visible, so returning focus is meaningful. */
  active?: boolean;
};

const PHONE_ALLOWED_PATTERN = /^[0-9+(). -]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INPUT_CLASS =
  "min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#111111] placeholder:text-slate-400 transition focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1";

/** Reads the stable machine code Nest puts in the error body or message prefix. */
function leadErrorCodeOf(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const candidate = err as { name?: unknown; details?: unknown; message?: unknown };
  if (!(err instanceof ApiError) && candidate.name !== "ApiError") return null;
  const details = candidate.details;
  if (details && typeof details === "object") {
    const directCode = (details as { code?: unknown }).code;
    if (typeof directCode === "string" && directCode.trim()) return directCode.trim();
    const rawMessage = (details as { message?: unknown }).message;
    const messages = Array.isArray(rawMessage)
      ? rawMessage.filter((item): item is string => typeof item === "string")
      : typeof rawMessage === "string"
        ? [rawMessage]
        : [];
    for (const text of messages) {
      const match = /^([A-Z][A-Z0-9_]{4,})\s*:/.exec(text.trim());
      if (match) return match[1];
    }
  }
  if (typeof candidate.message === "string") {
    const stripped = candidate.message.replace(/^API\s+\d{3}\s*:\s*/, "").trim();
    const match = /^([A-Z][A-Z0-9_]{4,})\s*:/.exec(stripped);
    if (match) return match[1];
  }
  return null;
}

/**
 * Public callback lead capture inside the customer chat widget. The endpoint
 * is public: the bearer token is attached best-effort so a signed-in customer
 * gets linked, while name/email prefill stays editable.
 */
export function ChatLeadForm({ modelSlug, sessionId, active = true }: ChatLeadFormProps) {
  const baseId = useId();
  const nameInputId = `${baseId}-name`;
  const phoneInputId = `${baseId}-phone`;
  const emailInputId = `${baseId}-email`;
  const messageInputId = `${baseId}-message`;
  const consentInputId = `${baseId}-consent`;
  const nameErrorId = `${baseId}-name-error`;
  const phoneErrorId = `${baseId}-phone-error`;
  const emailErrorId = `${baseId}-email-error`;
  const consentErrorId = `${baseId}-consent-error`;
  const messageCountId = `${baseId}-message-count`;

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [nameEdited, setNameEdited] = useState(false);
  const [emailEdited, setEmailEdited] = useState(false);
  const [nameError, setNameError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [consentError, setConsentError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ already: boolean } | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const consentRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const submitErrorRef = useRef<HTMLParagraphElement>(null);
  const hadResultRef = useRef(false);

  useEffect(() => {
    if (!active) return;
    if (result) resultRef.current?.focus();
    else if (submitError) submitErrorRef.current?.focus();
    else nameRef.current?.focus();
    // Only when the panel becomes visible; result/submitError transitions have their own effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  useEffect(() => {
    if (result) {
      hadResultRef.current = true;
      resultRef.current?.focus();
    } else if (hadResultRef.current) {
      hadResultRef.current = false;
      nameRef.current?.focus();
    }
  }, [result]);

  useEffect(() => {
    if (submitError) submitErrorRef.current?.focus();
  }, [submitError]);

  useEffect(() => {
    const prefill = () => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEYS.user);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { name?: unknown; email?: unknown };
        if (!nameEdited && typeof parsed.name === "string" && parsed.name.trim()) {
          setName(parsed.name.trim());
        }
        if (!emailEdited && typeof parsed.email === "string" && parsed.email.trim()) {
          setEmail(parsed.email.trim());
        }
      } catch {
        // Storage unavailable or malformed JSON: keep fields empty/editable.
      }
    };
    prefill();
    window.addEventListener("lacviet-auth-changed", prefill);
    return () => window.removeEventListener("lacviet-auth-changed", prefill);
  }, [nameEdited, emailEdited]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitError("");

    const normalizedName = name.trim();
    const normalizedPhone = phone.trim();
    const normalizedEmail = email.trim();
    const normalizedMessage = message.trim();

    let nextNameError = "";
    let nextPhoneError = "";
    let nextEmailError = "";
    let nextConsentError = "";

    if (!normalizedName) {
      nextNameError = "Vui lòng nhập họ tên.";
    } else if (normalizedName.length < 2 || normalizedName.length > 100) {
      nextNameError = "Họ tên cần từ 2 đến 100 ký tự.";
    }

    if (!normalizedPhone) {
      nextPhoneError = "Vui lòng nhập số điện thoại.";
    } else if (!PHONE_ALLOWED_PATTERN.test(normalizedPhone)) {
      nextPhoneError = "Số điện thoại chỉ gồm chữ số và các ký tự + ( ) . -.";
    } else if (normalizedPhone.length > 30) {
      nextPhoneError = "Số điện thoại quá dài. Vui lòng kiểm tra lại.";
    } else {
      const digits = normalizedPhone.replace(/\D/g, "").length;
      if (digits < 8 || digits > 15) {
        nextPhoneError = "Số điện thoại cần từ 8 đến 15 chữ số.";
      }
    }

    if (normalizedEmail && !EMAIL_PATTERN.test(normalizedEmail)) {
      nextEmailError = "Email chưa đúng định dạng. Vui lòng kiểm tra lại.";
    }

    if (!consent) {
      nextConsentError = "Vui lòng đồng ý để Lạc Việt EV liên hệ tư vấn.";
    }

    setNameError(nextNameError);
    setPhoneError(nextPhoneError);
    setEmailError(nextEmailError);
    setConsentError(nextConsentError);

    if (message.length > 1000) {
      setSubmitError("Nội dung cần tư vấn tối đa 1000 ký tự.");
      return;
    }

    const firstInvalid = nextNameError
      ? nameRef.current
      : nextPhoneError
        ? phoneRef.current
        : nextEmailError
          ? emailRef.current
          : nextConsentError
            ? consentRef.current
            : null;
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    setSubmitting(true);
    try {
      const body: LeadBody = {
        name: normalizedName,
        phone: normalizedPhone,
        consent: true,
      };
      if (normalizedEmail) body.email = normalizedEmail;
      if (normalizedMessage) body.message = normalizedMessage;
      if (modelSlug) body.modelSlug = modelSlug;
      if (sessionId) body.sessionId = sessionId;
      const token = window.localStorage.getItem(STORAGE_KEYS.token);
      let response: LeadResponse;
      try {
        response = await apiFetch<LeadResponse>("/chat/leads", {
          method: "POST",
          token,
          body: JSON.stringify(body),
        });
      } catch (err) {
        const code = leadErrorCodeOf(err);
        const hasMetadata = Boolean(body.modelSlug || body.sessionId);
        if ((code === "LEAD_MODEL_INVALID" || code === "LEAD_SESSION_INVALID") && hasMetadata) {
          // A bookmarked/invalid model slug or stale/foreign chat session must
          // not block the callback: retry once without the derived metadata.
          const retryBody: LeadBody = { ...body };
          delete retryBody.modelSlug;
          delete retryBody.sessionId;
          response = await apiFetch<LeadResponse>("/chat/leads", {
            method: "POST",
            token,
            body: JSON.stringify(retryBody),
          });
        } else {
          throw err;
        }
      }
      setResult({ already: Boolean(response?.already) });
    } catch (err) {
      setSubmitError(apiErrorMessageVi(err));
    } finally {
      setSubmitting(false);
    }
  }

  function startAnother() {
    setResult(null);
    setSubmitError("");
    setMessage("");
    setConsent(false);
    setConsentError("");
    setPhoneError("");
    setEmailError("");
    setNameError("");
  }

  return (
    <section aria-label="Để lại thông tin tư vấn" className="space-y-3">
      <h3 className="text-sm font-semibold text-[#111111]">Để lại thông tin tư vấn</h3>

      {result ? (
        <div
          ref={resultRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 focus:outline-none"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-emerald-900">
                {result.already ? "Yêu cầu của bạn đã được ghi nhận trước đó" : "Đã ghi nhận yêu cầu tư vấn"}
              </p>
              <button
                type="button"
                onClick={startAnother}
                className={`mt-3 inline-flex min-h-11 items-center rounded-full border border-emerald-700/30 bg-white px-4 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100 ${FOCUS_RING}`}
              >
                Gửi yêu cầu khác
              </button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate aria-busy={submitting} className="space-y-3">
          <div>
            <label htmlFor={nameInputId} className="mb-1 block text-xs font-semibold text-slate-700">
              Họ tên
            </label>
            <input
              id={nameInputId}
              ref={nameRef}
              name="name"
              type="text"
              autoComplete="name"
              required
              aria-required="true"
              maxLength={100}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? nameErrorId : undefined}
              value={name}
              disabled={submitting}
              onChange={(event) => {
                setNameEdited(true);
                setName(event.target.value);
                if (nameError) setNameError("");
              }}
              placeholder="Nguyễn Văn A"
              className={INPUT_CLASS}
            />
            {nameError ? (
              <p id={nameErrorId} role="alert" className="mt-1 text-xs font-semibold text-red-700">
                {nameError}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor={phoneInputId} className="mb-1 block text-xs font-semibold text-slate-700">
              Số điện thoại
            </label>
            <input
              id={phoneInputId}
              ref={phoneRef}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              aria-required="true"
              maxLength={30}
              aria-invalid={phoneError ? true : undefined}
              aria-describedby={phoneError ? phoneErrorId : undefined}
              value={phone}
              disabled={submitting}
              onChange={(event) => {
                setPhone(event.target.value);
                if (phoneError) setPhoneError("");
              }}
              placeholder="0912 345 678"
              className={INPUT_CLASS}
            />
            {phoneError ? (
              <p id={phoneErrorId} role="alert" className="mt-1 text-xs font-semibold text-red-700">
                {phoneError}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor={emailInputId} className="mb-1 block text-xs font-semibold text-slate-700">
              Email (không bắt buộc)
            </label>
            <input
              id={emailInputId}
              ref={emailRef}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={320}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? emailErrorId : undefined}
              value={email}
              disabled={submitting}
              onChange={(event) => {
                setEmailEdited(true);
                setEmail(event.target.value);
                if (emailError) setEmailError("");
              }}
              placeholder="ban@example.com"
              className={INPUT_CLASS}
            />
            {emailError ? (
              <p id={emailErrorId} role="alert" className="mt-1 text-xs font-semibold text-red-700">
                {emailError}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor={messageInputId} className="mb-1 block text-xs font-semibold text-slate-700">
              Nội dung cần tư vấn (không bắt buộc)
            </label>
            <textarea
              id={messageInputId}
              ref={messageRef}
              name="message"
              rows={3}
              maxLength={1000}
              aria-describedby={messageCountId}
              value={message}
              disabled={submitting}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Ví dụ: Tư vấn giá lăn bánh, lịch lái thử…"
              className={`${INPUT_CLASS} min-h-[88px] resize-y py-2`}
            />
            <div id={messageCountId} aria-live="polite" className="mt-1 text-right text-[11px] text-slate-500">
              {message.length}/1000 ký tự
            </div>
          </div>

          <div>
            <label
              htmlFor={consentInputId}
              className="flex min-h-11 cursor-pointer items-start gap-2.5 py-2 text-xs leading-5 text-slate-700"
            >
              <input
                id={consentInputId}
                ref={consentRef}
                name="consent"
                type="checkbox"
                required
                aria-required="true"
                aria-invalid={consentError ? true : undefined}
                aria-describedby={consentError ? consentErrorId : undefined}
                checked={consent}
                disabled={submitting}
                onChange={(event) => {
                  setConsent(event.target.checked);
                  if (consentError) setConsentError("");
                }}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300 text-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60"
              />
              <span>Tôi đồng ý để Lạc Việt EV liên hệ tư vấn qua số điện thoại/email đã cung cấp.</span>
            </label>
            {consentError ? (
              <p id={consentErrorId} role="alert" className="mt-1 text-xs font-semibold text-red-700">
                {consentError}
              </p>
            ) : null}
          </div>

          {submitError ? (
            <p
              ref={submitErrorRef}
              tabIndex={-1}
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 focus:outline-none"
            >
              {submitError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            aria-busy={submitting}
            className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0066CC] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0055B3] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
          >
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                Đang gửi…
              </>
            ) : (
              "Gửi yêu cầu tư vấn"
            )}
          </button>
        </form>
      )}
    </section>
  );
}
