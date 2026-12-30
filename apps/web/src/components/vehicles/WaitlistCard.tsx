"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { useAuth } from "@/hooks/useAuth";

export type WaitlistCardProps = {
  id?: string;
  model: { id: string; slug: string; name: string };
  trims: Array<{ id: string; name: string }>;
};

type WaitlistResponse = {
  id?: string;
  status?: string;
  already?: boolean;
};

type SubmitResult = {
  email: string;
  already: boolean;
  linked: boolean;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INPUT_CLASS =
  "min-h-11 w-full rounded-xl border border-black/15 bg-white px-3.5 text-sm text-[#111111] placeholder:text-[#8A8A8A] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Public waitlist signup for a vehicle model / optional trim. The copy stays
 * honest: this records demand and, when the signed-in account email matches,
 * links the entry so updates can appear in Lạc Việt ID; it never promises an
 * email send. The endpoint is public; a bearer token is sent best-effort so a
 * signed-in customer is linked, while the prefilled email stays editable.
 */
export function WaitlistCard({ id = "waitlist", model, trims }: WaitlistCardProps) {
  const { user, token } = useAuth();
  const [email, setEmail] = useState("");
  const [emailEdited, setEmailEdited] = useState(false);
  const [name, setName] = useState("");
  const [trimId, setTrimId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [result, setResult] = useState<SubmitResult | null>(null);

  useEffect(() => {
    if (!emailEdited && user?.email) setEmail(user.email);
  }, [emailEdited, user?.email]);

  const headingId = `${id}-heading`;
  const emailInputId = `${id}-email`;
  const nameInputId = `${id}-name`;
  const trimSelectId = `${id}-trim`;
  const emailErrorId = `${id}-email-error`;
  const submitErrorId = `${id}-submit-error`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setEmailError("");
    setSubmitError("");

    const normalizedEmail = email.trim();
    const normalizedName = name.trim();
    if (!normalizedEmail) {
      setEmailError("Vui lòng nhập email để ghi nhận đăng ký.");
      return;
    }
    if (!EMAIL_PATTERN.test(normalizedEmail)) {
      setEmailError("Email chưa đúng định dạng. Vui lòng kiểm tra lại.");
      return;
    }

    setSubmitting(true);
    try {
      const body: { email: string; name?: string; modelId: string; trimId?: string } = {
        email: normalizedEmail,
        modelId: model.id,
      };
      if (normalizedName) body.name = normalizedName;
      if (trimId) body.trimId = trimId;
      const response = await apiFetch<WaitlistResponse>("/waitlist", {
        method: "POST",
        token: token ?? undefined,
        body: JSON.stringify(body),
      });
      const linked = Boolean(token && user?.email && normalizedEmail.toLowerCase() === user.email.trim().toLowerCase());
      setResult({ email: normalizedEmail, already: Boolean(response?.already), linked });
    } catch (err) {
      setSubmitError(apiErrorMessageVi(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className="scroll-mt-24 border-t border-black/[0.06] bg-[#FAFAFA] px-4 py-16 sm:px-6 lg:px-8 lg:py-20"
    >
      <div className="mx-auto max-w-[1280px]">
        <div className="grid gap-8 rounded-2xl border border-black/[0.08] bg-white p-6 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.35)] sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:gap-12">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#D01828]">Đăng ký quan tâm</p>
            <h2 id={headingId} className="mt-2 text-2xl font-bold tracking-tight text-[#111111] sm:text-3xl">
              Nhận thông báo khi có cập nhật
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-[#555555]">
              Đăng ký để được ghi nhận nhu cầu. Đăng nhập bằng email bạn dùng để nhận thông báo cập nhật trong Lạc Việt ID khi mẫu xe/phiên bản có thông tin mới.
            </p>
            <p className="mt-2 text-sm text-[#666666]">
              Mẫu xe: <span className="font-semibold text-[#111111]">{model.name}</span>
            </p>
          </div>

          <div>
            {result ? (
              <div role="status" aria-live="polite" className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                  <div className="min-w-0">
                    <p className="text-base font-bold text-emerald-900">
                      {result.already ? "Bạn đã đăng ký trước đó" : "Đã ghi nhận đăng ký"}
                    </p>
                    <p className="mt-1 text-sm leading-6 text-emerald-900/80">
                      {result.already
                        ? result.linked
                          ? `Email ${result.email} đã có trong danh sách theo dõi. Thông báo cập nhật sẽ hiển thị trong Lạc Việt ID khi có thông tin mới.`
                          : `Email ${result.email} đã có trong danh sách theo dõi. Đăng nhập bằng email này để nhận thông báo cập nhật trong Lạc Việt ID.`
                        : result.linked
                          ? `Đã ghi nhận nhu cầu cho email ${result.email}. Thông báo cập nhật sẽ hiển thị trong Lạc Việt ID khi mẫu xe/phiên bản có thông tin mới.`
                          : `Đã ghi nhận nhu cầu cho email ${result.email}. Đăng nhập bằng email này để nhận thông báo cập nhật trong Lạc Việt ID.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setResult(null)}
                      className="mt-3 inline-flex min-h-11 items-center rounded-full border border-emerald-700/30 bg-white px-4 text-xs font-bold uppercase tracking-[0.08em] text-emerald-900 transition hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                    >
                      Đăng ký email khác
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} aria-busy={submitting} className="space-y-4">
                <div>
                  <label htmlFor={trimSelectId} className="block text-sm font-semibold text-[#333333]">
                    Phiên bản quan tâm
                  </label>
                  <select
                    id={trimSelectId}
                    name="trimId"
                    value={trimId}
                    disabled={submitting}
                    onChange={(event) => setTrimId(event.target.value)}
                    className={`${INPUT_CLASS} mt-1.5`}
                  >
                    <option value="">Bất kỳ phiên bản</option>
                    {trims.map((trim) => (
                      <option key={trim.id} value={trim.id}>
                        {trim.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor={emailInputId} className="block text-sm font-semibold text-[#333333]">
                    Email
                  </label>
                  <input
                    id={emailInputId}
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    aria-required="true"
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
                    className={`${INPUT_CLASS} mt-1.5`}
                  />
                  {emailError ? (
                    <p id={emailErrorId} role="alert" className="mt-1.5 text-xs font-semibold text-red-700">
                      {emailError}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor={nameInputId} className="block text-sm font-semibold text-[#333333]">
                    Họ tên (không bắt buộc)
                  </label>
                  <input
                    id={nameInputId}
                    name="name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    disabled={submitting}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Nguyễn Văn A"
                    className={`${INPUT_CLASS} mt-1.5`}
                  />
                </div>

                {submitError ? (
                  <p
                    id={submitErrorId}
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-medium text-red-800"
                  >
                    {submitError}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#D01828] px-5 text-xs font-bold uppercase tracking-[0.08em] text-white transition hover:bg-[#D91122] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {submitting ? (
                    <>
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      Đang gửi…
                    </>
                  ) : (
                    "Đăng ký nhận thông báo"
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
