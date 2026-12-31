/**
 * Branded vi-VN transactional and promotional email templates.
 *
 * Pure rendering only: no database/network access, deterministic output, and
 * every dynamic value is escaped before entering HTML. Each template renders
 * both an email-client-safe responsive HTML body and a plain-text alternative.
 */

export interface RenderedTransactionalEmail {
  subject: string;
  html: string;
  text: string;
}

type Payload = Record<string, unknown>;

type EmailLine = { label: string; value: string };

type OfferBlock = {
  eyebrow: string;
  code: string;
  headline: string;
  name: string;
  description: string | null;
  terms: string[];
};

type ThemeKey =
  | 'default'
  | 'newyear'
  | 'tet'
  | 'valentine'
  | 'women'
  | 'national'
  | 'family'
  | 'blackfriday'
  | 'christmas'
  | 'birthday';

type Theme = {
  header: string;
  accent: string;
  soft: string;
  button: string;
};

type TemplateBody = {
  subject: string;
  preheader: string;
  eyebrow?: string;
  title: string;
  intro: string;
  bullets?: string[];
  lines: EmailLine[];
  offer?: OfferBlock | null;
  href: string;
  cta: string;
  secondaryHref?: string;
  secondaryCta?: string;
  footerNote?: string;
  unsubscribe?: boolean;
  theme?: ThemeKey;
};

const SITE_BASE_URL = 'https://lacviet-ev.vercel.app';
const ACCOUNT_BASE_URL = `${SITE_BASE_URL}/me`;
const LOGIN_URL = `${SITE_BASE_URL}/login`;
const VEHICLES_URL = `${SITE_BASE_URL}/vehicles`;
const UNSUBSCRIBE_URL = `${SITE_BASE_URL}/unsubscribe`;

const THEMES: Record<ThemeKey, Theme> = {
  default: { header: '#003F87', accent: '#0066CC', soft: '#EAF2FB', button: '#0066CC' },
  newyear: { header: '#0B3B70', accent: '#C2410C', soft: '#FFF1E7', button: '#C2410C' },
  tet: { header: '#9F1D22', accent: '#B91C1C', soft: '#FEF2F2', button: '#B91C1C' },
  valentine: { header: '#9D174D', accent: '#BE185D', soft: '#FDF2F8', button: '#BE185D' },
  women: { header: '#9D174D', accent: '#BE185D', soft: '#FDF2F8', button: '#BE185D' },
  national: { header: '#991B1B', accent: '#B91C1C', soft: '#FEF2F2', button: '#B91C1C' },
  family: { header: '#075985', accent: '#0369A1', soft: '#F0F9FF', button: '#0369A1' },
  blackfriday: { header: '#111827', accent: '#B45309', soft: '#FFFBEB', button: '#111827' },
  christmas: { header: '#065F46', accent: '#047857', soft: '#ECFDF5', button: '#047857' },
  birthday: { header: '#6D28D9', accent: '#B45309', soft: '#FEF3C7', button: '#6D28D9' },
};

const SERVICE_TYPE_LABELS: Record<string, string> = {
  MAINTENANCE: 'Bảo dưỡng định kỳ',
  BATTERY_CHECK: 'Kiểm tra pin',
  SOFTWARE_UPDATE: 'Cập nhật phần mềm',
  REPAIR_INSPECTION: 'Kiểm tra sửa chữa',
};

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** Single-line variant for subject lines and metadata headers. */
function singleLine(value: unknown): string | null {
  return stringValue(value)?.replace(/[\r\n]+/g, ' ').trim() || null;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Only absolute http(s) URLs may land in an email link. Anything malformed
 * or with a script/data scheme falls back to the safe login page so a bad
 * payload can never turn into a phishing or injection link.
 */
function safeHttpUrl(value: unknown, fallback: string = LOGIN_URL): string {
  const raw = stringValue(value);
  if (!raw) return fallback;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return raw;
  } catch {
    // fall through to the fallback
  }
  return fallback;
}

/**
 * Renders a safe absolute storefront link for payloads that carry the app's
 * relative path (e.g. `/vehicles/<slug>?from=price-alert&trim=<id>`). Relative
 * traversal, protocol-relative URLs, backslashes and non-http(s) schemes are
 * rejected and replaced with the safe account fallback.
 */
function storefrontUrl(value: unknown, fallback: string = ACCOUNT_BASE_URL): string {
  const raw = stringValue(value);
  if (raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) {
    try {
      const resolved = new URL(raw, SITE_BASE_URL);
      if (resolved.origin === new URL(SITE_BASE_URL).origin) return resolved.toString();
    } catch {
      // fall through to the fallback
    }
  }
  return safeHttpUrl(raw, fallback);
}

function integerString(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') return null;
  const raw = String(value);
  return /^\d+$/.test(raw) ? raw : null;
}

function moneyValue(value: unknown): string | null {
  const raw = integerString(value);
  if (raw === null) return null;
  return `${BigInt(raw).toLocaleString('vi-VN')} ₫`;
}

function percentValue(value: unknown): string | null {
  const raw = integerString(value);
  if (raw === null) return null;
  const bps = BigInt(raw);
  if (bps <= 0n) return null;
  const whole = bps / 100n;
  const fraction = bps % 100n;
  let text = whole.toString();
  if (fraction !== 0n) text += `,${fraction.toString().padStart(2, '0').replace(/0+$/, '')}`;
  return `Giảm ${text}%`;
}

function shortDateValue(value: unknown): string | null {
  const raw = stringValue(value);
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function line(label: string, value: string | null): EmailLine[] {
  return value ? [{ label, value }] : [];
}

function orderReference(payload: Payload): string | null {
  return stringValue(payload.orderId);
}

function dealerValue(payload: Payload): string | null {
  const name = stringValue(payload.dealerName);
  if (!name) return null;
  const address = stringValue(payload.dealerAddress);
  const city = stringValue(payload.dealerCity);
  const place = [address, city].filter(Boolean).join(', ');
  return place ? `${name} — ${place}` : name;
}

function homeAddressValue(payload: Payload): string | null {
  const parts = [payload.homeAddress, payload.homeWard, payload.homeDistrict, payload.homeCity]
    .map(stringValue)
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(', ') : null;
}

function testDriveTime(payload: Payload): string | null {
  const rawDate = stringValue(payload.slotDate);
  const startTime = stringValue(payload.startTime);
  if (!rawDate && !startTime) return null;
  if (!rawDate) return startTime;
  const date = new Date(rawDate);
  if (Number.isNaN(date.getTime())) return [startTime, rawDate].filter(Boolean).join(' ');
  const day = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
  return startTime ? `${startTime} ngày ${day}` : `ngày ${day}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function readOffer(value: unknown, eyebrow: string): OfferBlock | null {
  const raw = recordValue(value);
  if (!raw) return null;
  const code = singleLine(raw.couponCode);
  if (!code) return null;

  const discountType = singleLine(raw.discountType);
  const fixedAmount = discountType === 'FIXED' ? moneyValue(raw.discountValue) : null;
  const discountLabel =
    discountType === 'PERCENTAGE'
      ? percentValue(raw.discountValue)
      : discountType === 'FIXED' && fixedAmount
        ? `Giảm ${fixedAmount}`
        : null;
  const terms: string[] = [];
  const maxDiscount = moneyValue(raw.maxDiscountVnd);
  if (discountType === 'PERCENTAGE' && maxDiscount) terms.push(`Giảm tối đa ${maxDiscount}`);
  const minOrder = integerString(raw.minOrderVnd);
  const minOrderLabel = moneyValue(raw.minOrderVnd);
  if (minOrder !== null && BigInt(minOrder) > 0n && minOrderLabel) terms.push(`Đơn từ ${minOrderLabel}`);
  const expires = shortDateValue(raw.endsAt);
  if (expires) terms.push(`Hết hạn ${expires}`);

  return {
    eyebrow,
    code,
    headline: discountLabel ?? 'Ưu đãi đặc biệt',
    name: singleLine(raw.couponName) ?? 'Ưu đãi Lạc Việt EV',
    description: singleLine(raw.description),
    terms,
  };
}

function renderBullets(bullets: string[], theme: Theme): string {
  if (bullets.length === 0) return '';
  const rows = bullets
    .map(
      (bullet) => `<tr>
        <td style="padding:4px 10px 4px 0;color:${theme.accent};font-size:14px;font-weight:700;vertical-align:top;width:18px;">&#10003;</td>
        <td style="padding:4px 0;color:#334155;font-size:14px;line-height:1.55;">${escapeHtml(bullet)}</td>
      </tr>`,
    )
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px;">${rows}</table>`;
}

function renderOffer(offer: OfferBlock, theme: Theme): string {
  const terms = offer.terms.length
    ? `<div style="margin-top:12px;font-size:12px;line-height:1.6;color:#475569;">${offer.terms.map(escapeHtml).join(' · ')}</div>`
    : '';
  const description = offer.description
    ? `<p style="margin:6px 0 0;font-size:13px;line-height:1.55;color:#475569;">${escapeHtml(offer.description)}</p>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 22px;background:${theme.soft};border:1px dashed ${theme.accent};border-radius:12px;border-collapse:separate;">
    <tr>
      <td style="padding:20px 22px;font-family:Arial,Helvetica,sans-serif;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${theme.accent};">${escapeHtml(offer.eyebrow)}</div>
        <div style="margin-top:8px;font-size:24px;line-height:1.25;font-weight:800;color:#0f172a;">${escapeHtml(offer.headline)}</div>
        <div style="margin-top:4px;font-size:14px;line-height:1.5;font-weight:700;color:#1e293b;">${escapeHtml(offer.name)}</div>
        ${description}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:14px;border-collapse:separate;">
          <tr>
            <td style="padding:10px 16px;background:#ffffff;border:1px solid ${theme.accent};border-radius:8px;font-family:'Courier New',Courier,monospace;font-size:22px;font-weight:700;letter-spacing:0.08em;color:${theme.accent};">${escapeHtml(offer.code)}</td>
          </tr>
        </table>
        ${terms}
      </td>
    </tr>
  </table>`;
}

function renderLines(lines: EmailLine[]): string {
  if (lines.length === 0) return '';
  const rows = lines
    .map(
      ({ label, value }, index) => `<tr>
        <td style="padding:10px 16px 10px 0;color:#64748b;font-size:13px;line-height:1.5;vertical-align:top;white-space:nowrap;${index > 0 ? 'border-top:1px solid #e8edf3;' : ''}">${escapeHtml(label)}</td>
        <td style="padding:10px 0;color:#0f172a;font-size:14px;font-weight:600;line-height:1.5;${index > 0 ? 'border-top:1px solid #e8edf3;' : ''}">${escapeHtml(value)}</td>
      </tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 22px;">${rows}</table>`;
}

function renderHtml(template: TemplateBody): string {
  const theme = THEMES[template.theme ?? 'default'];
  const bullets = template.bullets && template.bullets.length > 0 ? renderBullets(template.bullets, theme) : '';
  const offer = template.offer ? renderOffer(template.offer, theme) : '';
  const rows = renderLines(template.lines);
  const secondary =
    template.secondaryHref && template.secondaryCta
      ? `<p style="margin:14px 0 0;"><a href="${escapeHtml(template.secondaryHref)}" style="color:${theme.accent};font-size:13px;font-weight:700;text-decoration:underline;">${escapeHtml(template.secondaryCta)}</a></p>`
      : '';
  const footerNote =
    template.footerNote ??
    (template.unsubscribe
      ? 'Bạn nhận được email này vì đã đồng ý nhận thông tin ưu đãi từ Lạc Việt EV.'
      : 'Email giao dịch được gửi tự động cho tài khoản Lạc Việt ID của bạn.');
  const unsubscribe = template.unsubscribe
    ? `<p style="margin:8px 0 0;font-size:12px;line-height:1.6;color:#64748b;">Không muốn nhận thêm ưu đãi? <a href="${escapeHtml(UNSUBSCRIBE_URL)}" style="color:${theme.accent};text-decoration:underline;">Hủy nhận email khuyến mãi</a>.</p>`
    : '';

  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${escapeHtml(template.subject)}</title>
    <style>
      @media (max-width: 620px) {
        .lv-container { width: 100% !important; }
        .lv-pad { padding: 24px 20px !important; }
        .lv-button { display: block !important; text-align: center !important; }
        .lv-footer { padding: 18px 20px !important; }
      }
    </style>
  </head>
  <body style="margin:0;padding:0;background:#eef2f7;">
    <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(template.preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;border-collapse:collapse;">
      <tr>
        <td align="center" style="padding:28px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="lv-container" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dbe3ec;border-radius:16px;border-collapse:separate;overflow:hidden;">
            <tr>
              <td style="padding:22px 30px;background:${theme.header};font-family:Arial,Helvetica,sans-serif;">
                <a href="${escapeHtml(SITE_BASE_URL)}" style="color:#ffffff;text-decoration:none;font-size:18px;font-weight:800;letter-spacing:0.08em;">LẠC VIỆT EV</a>
                <div style="margin-top:4px;font-size:11px;line-height:1.4;color:rgba(255,255,255,0.78);letter-spacing:0.06em;">XE ĐIỆN · LÁI THỬ · HẬU MÃI</div>
              </td>
            </tr>
            <tr>
              <td class="lv-pad" style="padding:30px 32px 32px;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
                ${template.eyebrow ? `<div style="margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${theme.accent};">${escapeHtml(template.eyebrow)}</div>` : ''}
                <h1 style="margin:0 0 14px;font-size:24px;line-height:1.32;font-weight:800;color:#0f172a;">${escapeHtml(template.title)}</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.65;color:#334155;">${escapeHtml(template.intro)}</p>
                ${bullets}
                ${offer}
                ${rows}
                <p style="margin:24px 0 0;">
                  <a class="lv-button" href="${escapeHtml(template.href)}" style="display:inline-block;background:${theme.button};color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;line-height:1;padding:14px 24px;border-radius:10px;">${escapeHtml(template.cta)}</a>
                </p>
                ${secondary}
              </td>
            </tr>
            <tr>
              <td class="lv-footer" style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e8edf3;font-family:Arial,Helvetica,sans-serif;">
                <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">${escapeHtml(footerNote)}</p>
                ${unsubscribe}
                <p style="margin:10px 0 0;font-size:12px;line-height:1.6;color:#94a3b8;">Lạc Việt EV · <a href="${escapeHtml(SITE_BASE_URL)}" style="color:#64748b;text-decoration:underline;">lacviet-ev.vercel.app</a></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderText(template: TemplateBody): string {
  const lines = template.lines.map(({ label, value }) => `${label}: ${value}`).join('\n');
  const bullets = template.bullets && template.bullets.length > 0 ? template.bullets.map((bullet) => `- ${bullet}`).join('\n') : '';
  const offer = template.offer
    ? `${template.offer.eyebrow}: ${template.offer.headline}\n${template.offer.name}${template.offer.description ? `\n${template.offer.description}` : ''}\nMã ưu đãi: ${template.offer.code}${template.offer.terms.length ? `\n${template.offer.terms.join(' · ')}` : ''}`
    : '';
  const secondary = template.secondaryHref && template.secondaryCta ? `${template.secondaryCta}: ${template.secondaryHref}` : '';
  const footerNote =
    template.footerNote ??
    (template.unsubscribe
      ? 'Bạn nhận được email này vì đã đồng ý nhận thông tin ưu đãi từ Lạc Việt EV.'
      : 'Email giao dịch được gửi tự động cho tài khoản Lạc Việt ID của bạn.');
  const unsubscribe = template.unsubscribe ? `Hủy nhận email khuyến mãi: ${UNSUBSCRIBE_URL}` : '';

  return [
    'Lạc Việt EV',
    template.title,
    '',
    template.intro,
    bullets ? `\n${bullets}` : '',
    offer ? `\n${offer}` : '',
    lines ? `\n${lines}` : '',
    '',
    `${template.cta}: ${template.href}`,
    secondary,
    '',
    footerNote,
    unsubscribe,
  ]
    .filter((part, index, parts) => !(part === '' && parts[index - 1] === ''))
    .join('\n');
}

function finish(template: TemplateBody): RenderedTransactionalEmail {
  const preheader = template.preheader || template.intro;
  const body = { ...template, preheader };
  return { subject: template.subject, html: renderHtml(body), text: renderText(body) };
}

function orderCreated(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  const suffix = orderId ? ` ${orderId}` : '';
  return finish({
    subject: `Đơn đặt cọc${suffix} đã được tạo`,
    preheader: 'Đơn đặt cọc của bạn đã được ghi nhận và đang chờ thanh toán.',
    eyebrow: 'Xác nhận đơn hàng',
    title: 'Đơn đặt cọc đã được tạo',
    intro: 'Lạc Việt EV đã ghi nhận đơn đặt cọc của bạn. Đơn hàng đang chờ thanh toán đặt cọc.',
    lines: [
      ...line('Mã đơn hàng', orderId),
      ...line('Giá trị đơn hàng', moneyValue(payload.payableVnd ?? payload.amountVnd)),
      ...line('Tiền đặt cọc', moneyValue(payload.depositVnd)),
      ...line('Đại lý', dealerValue(payload)),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function depositPaid(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  const suffix = orderId ? ` ${orderId}` : '';
  return finish({
    subject: `Đã xác nhận đặt cọc đơn${suffix}`,
    preheader: 'Khoản đặt cọc cho đơn hàng của bạn đã được xác nhận.',
    eyebrow: 'Thanh toán thành công',
    title: 'Đặt cọc thành công',
    intro: 'Khoản đặt cọc cho đơn hàng của bạn đã được xác nhận.',
    lines: [
      ...line('Mã đơn hàng', orderId),
      ...line('Số tiền đặt cọc', moneyValue(payload.amountVnd)),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function testDriveBooked(payload: Payload): RenderedTransactionalEmail {
  const atHome = payload.deliveryMode === 'AT_HOME';
  return finish({
    subject: atHome ? 'Đã ghi nhận lịch lái thử tại nhà' : 'Lịch lái thử đã được xác nhận',
    preheader: atHome
      ? 'Yêu cầu lái thử tại nhà của bạn đã được ghi nhận.'
      : 'Lịch lái thử của bạn đã được xác nhận tại đại lý.',
    eyebrow: 'Lịch hẹn lái thử',
    title: atHome ? 'Đã ghi nhận lịch lái thử tại nhà' : 'Lịch lái thử đã được xác nhận',
    intro: atHome
      ? 'Yêu cầu lái thử tại nhà của bạn đã được ghi nhận. Nhân viên đại lý sẽ liên hệ để xác nhận thời gian và khu vực phục vụ.'
      : 'Lịch lái thử của bạn đã được xác nhận tại đại lý.',
    lines: [
      ...line('Mã lịch hẹn', stringValue(payload.bookingId)),
      ...line('Mẫu xe', stringValue(payload.modelSlug)),
      ...line('Đại lý', dealerValue(payload)),
      ...line('Thời gian', testDriveTime(payload)),
      ...line('Hình thức', atHome ? 'Lái thử tại nhà' : 'Lái thử tại đại lý'),
      ...(atHome ? line('Địa chỉ nhận xe', homeAddressValue(payload)) : []),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=testdrives`,
    cta: 'Xem lịch lái thử',
  });
}

function serviceBookingBooked(payload: Payload): RenderedTransactionalEmail {
  const serviceType = stringValue(payload.serviceType);
  const serviceLabel = serviceType ? (SERVICE_TYPE_LABELS[serviceType] ?? 'Dịch vụ khác') : null;
  const vehicle = [stringValue(payload.vehiclePlate), stringValue(payload.modelSlug)].filter(Boolean).join(' · ') || null;
  return finish({
    subject: 'Đã ghi nhận lịch bảo dưỡng',
    preheader: 'Lạc Việt EV đã ghi nhận lịch hẹn bảo dưỡng của bạn.',
    eyebrow: 'Lịch hẹn dịch vụ',
    title: 'Lịch bảo dưỡng đã được ghi nhận',
    intro:
      'Lạc Việt EV đã ghi nhận lịch hẹn bảo dưỡng của bạn. Đại lý sẽ liên hệ xác nhận lịch hẹn trong thời gian sớm nhất.',
    lines: [
      ...line('Mã lịch hẹn', stringValue(payload.bookingId)),
      ...line('Dịch vụ', serviceLabel),
      ...line('Xe', vehicle),
      ...line('Đại lý', dealerValue(payload)),
      ...line('Thời gian', testDriveTime(payload)),
      ...line('Ghi chú', stringValue(payload.note)),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=service`,
    cta: 'Xem lịch bảo dưỡng',
  });
}

function priceDropAlert(payload: Payload): RenderedTransactionalEmail {
  const model = stringValue(payload.model) ?? stringValue(payload.modelSlug);
  const trim = stringValue(payload.trim);
  const oldPrice = moneyValue(payload.old);
  const newPrice = moneyValue(payload.new ?? payload.price);
  const name = [model, trim].filter(Boolean).join(' · ') || 'Mẫu xe bạn theo dõi';
  return finish({
    subject: singleLine(`${name} vừa giảm giá`) ?? 'Giá xe bạn theo dõi vừa giảm',
    preheader: 'Giá niêm yết của mẫu xe bạn đang theo dõi vừa được điều chỉnh giảm.',
    eyebrow: 'Thông báo giảm giá',
    title: 'Giá xe bạn theo dõi vừa giảm',
    intro: 'Giá niêm yết của mẫu xe bạn đang theo dõi vừa được điều chỉnh giảm.',
    lines: [
      ...line('Mẫu xe', model),
      ...line('Phiên bản', trim),
      ...line('Giá cũ', oldPrice),
      ...line('Giá mới', newPrice),
    ],
    href: storefrontUrl(payload.href),
    cta: 'Xem giá xe',
  });
}

function testDriveReminder(payload: Payload): RenderedTransactionalEmail {
  const atHome = payload.deliveryMode === 'AT_HOME';
  return finish({
    subject: 'Nhắc lịch lái thử sắp diễn ra',
    preheader: 'Lịch lái thử của bạn sẽ bắt đầu trong vòng 24 giờ tới.',
    eyebrow: 'Nhắc lịch hẹn',
    title: 'Lịch lái thử của bạn sắp bắt đầu',
    intro: atHome
      ? 'Lịch lái thử tại nhà của bạn sẽ diễn ra trong vòng 24 giờ tới. Nhân viên đại lý sẽ liên hệ để xác nhận thời gian và khu vực phục vụ.'
      : 'Lịch lái thử tại đại lý của bạn sẽ diễn ra trong vòng 24 giờ tới. Vui lòng có mặt đúng giờ.',
    lines: [
      ...line('Mã lịch hẹn', stringValue(payload.bookingId)),
      ...line('Mẫu xe', stringValue(payload.modelSlug)),
      ...line('Đại lý', dealerValue(payload)),
      ...line('Thời gian', testDriveTime(payload)),
      ...line('Hình thức', atHome ? 'Lái thử tại nhà' : 'Lái thử tại đại lý'),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=testdrives`,
    cta: 'Xem lịch lái thử',
  });
}

function orderCancelled(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  const refund = moneyValue(payload.refundVnd);
  const suffix = orderId ? ` ${orderId}` : '';
  return finish({
    subject: `Đơn hàng${suffix} đã được hủy`,
    preheader: 'Đơn hàng của bạn đã được hủy.',
    eyebrow: 'Cập nhật đơn hàng',
    title: 'Đơn hàng đã được hủy',
    intro: refund
      ? 'Đơn hàng của bạn đã được hủy. Khoản hoàn tiền đang chờ nhân viên xử lý.'
      : 'Đơn hàng của bạn đã được hủy.',
    lines: [...line('Mã đơn hàng', orderId), ...line('Khoản hoàn tiền', refund)],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function refundRequested(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  return finish({
    subject: `Yêu cầu hoàn tiền${orderId ? ` cho đơn ${orderId}` : ''} đã được ghi nhận`,
    preheader: 'Yêu cầu hoàn tiền của bạn đang chờ nhân viên xử lý.',
    eyebrow: 'Hoàn tiền',
    title: 'Yêu cầu hoàn tiền đã được ghi nhận',
    intro: 'Khoản hoàn tiền của bạn đang chờ nhân viên Lạc Việt EV xử lý.',
    lines: [...line('Mã đơn hàng', orderId), ...line('Số tiền hoàn', moneyValue(payload.amountVnd))],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function refundProcessed(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  return finish({
    subject: `Đã hoàn tiền${orderId ? ` cho đơn ${orderId}` : ''}`,
    preheader: 'Khoản hoàn tiền cho đơn hàng của bạn đã được xử lý.',
    eyebrow: 'Hoàn tiền',
    title: 'Đã hoàn tiền',
    intro:
      'Khoản hoàn tiền cho đơn hàng của bạn đã được xử lý. Thời gian tiền về tài khoản phụ thuộc vào ngân hàng hoặc nhà cung cấp thanh toán.',
    lines: [...line('Mã đơn hàng', orderId), ...line('Số tiền hoàn', moneyValue(payload.amountVnd))],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function refundRejected(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  return finish({
    subject: `Yêu cầu hoàn tiền${orderId ? ` cho đơn ${orderId}` : ''} không được duyệt`,
    preheader: 'Yêu cầu hoàn tiền cho đơn hàng của bạn không được duyệt.',
    eyebrow: 'Hoàn tiền',
    title: 'Yêu cầu hoàn tiền không được duyệt',
    intro: 'Yêu cầu hoàn tiền cho đơn hàng của bạn không được duyệt. Vui lòng liên hệ đại lý để biết chi tiết.',
    lines: [...line('Mã đơn hàng', orderId), ...line('Số tiền yêu cầu', moneyValue(payload.amountVnd))],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function passwordReset(payload: Payload): RenderedTransactionalEmail {
  const resetUrl = safeHttpUrl(payload.resetUrl);
  return finish({
    subject: 'Đặt lại mật khẩu Lạc Việt ID',
    preheader: 'Liên kết đặt lại mật khẩu có hiệu lực trong 15 phút.',
    eyebrow: 'Bảo mật tài khoản',
    title: 'Đặt lại mật khẩu',
    intro:
      'Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Liên kết bên dưới có hiệu lực trong 15 phút và chỉ sử dụng được một lần. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.',
    lines: [...line('Thời hạn liên kết', '15 phút')],
    href: resetUrl,
    cta: 'Đặt lại mật khẩu',
  });
}

function userRegistered(payload: Payload): RenderedTransactionalEmail {
  const displayName = singleLine(payload.displayName) ?? 'bạn';
  const greetingName = displayName === 'bạn' ? 'bạn' : displayName;
  const offer = readOffer(payload.offer, 'Quà chào mừng thành viên mới');
  return finish({
    subject: singleLine(`Chào mừng ${greetingName} đến với Lạc Việt EV`) ?? 'Chào mừng bạn đến với Lạc Việt EV',
    preheader: 'Tài khoản Lạc Việt ID của bạn đã sẵn sàng.',
    eyebrow: 'Lạc Việt ID',
    title: 'Tài khoản Lạc Việt ID đã sẵn sàng',
    intro: `Xin chào ${greetingName}, tài khoản Lạc Việt ID của bạn đã được tạo thành công. Từ giờ bạn có thể quản lý mọi hành trình xe điện trong một tài khoản.`,
    bullets: [
      'Theo dõi đơn đặt cọc, thanh toán và hoàn tiền',
      'Đặt lịch lái thử, bảo dưỡng và quản lý hồ sơ xe',
      'Lưu cấu hình xe, theo dõi giá và nhận ưu đãi thành viên',
    ],
    lines: [],
    offer,
    href: VEHICLES_URL,
    cta: 'Khám phá xe điện',
    secondaryHref: `${ACCOUNT_BASE_URL}?tab=notifications`,
    secondaryCta: 'Quản lý tài khoản',
    footerNote: offer
      ? 'Bạn nhận được ưu đãi chào mừng khi tạo tài khoản Lạc Việt ID. Có thể tắt email khuyến mãi bất kỳ lúc nào.'
      : 'Email được gửi tự động sau khi bạn tạo tài khoản Lạc Việt ID.',
    unsubscribe: true,
  });
}

function promotionOccasion(payload: Payload): RenderedTransactionalEmail {
  const occasionName = singleLine(payload.occasionName) ?? 'Ưu đãi đặc biệt';
  const occasionTheme = singleLine(payload.occasionTheme) as ThemeKey | null;
  const theme: ThemeKey = occasionTheme && occasionTheme in THEMES ? occasionTheme : 'default';
  const eyebrow = singleLine(payload.occasionEyebrow) ?? 'Ưu đãi đặc biệt';
  const headline = singleLine(payload.occasionHeadline) ?? 'Ưu đãi dành riêng cho bạn';
  const message =
    singleLine(payload.occasionMessage) ?? 'Lạc Việt EV gửi bạn ưu đãi đặc biệt nhân dịp này.';
  const displayName = singleLine(payload.displayName) ?? 'bạn';
  const offer = readOffer(payload.offer, 'Ưu đãi đặc biệt');
  const subject = offer
    ? singleLine(`${occasionName} · ${offer.headline}`) ?? occasionName
    : singleLine(`${occasionName} · Ưu đãi đặc biệt`) ?? occasionName;

  return finish({
    subject,
    preheader: message,
    eyebrow,
    title: headline,
    intro: `Xin chào ${displayName}, ${message}`,
    lines: [],
    offer,
    href: storefrontUrl(payload.href, VEHICLES_URL),
    cta: 'Nhận ưu đãi',
    footerNote: 'Bạn nhận được email này vì đã đồng ý nhận thông tin ưu đãi từ Lạc Việt EV.',
    unsubscribe: true,
    theme,
  });
}

function cartDiscountAlert(payload: Payload): RenderedTransactionalEmail {
  const model = singleLine(payload.model) ?? singleLine(payload.modelSlug) ?? 'Mẫu xe trong giỏ hàng';
  const trim = singleLine(payload.trim);
  const subjectName = trim ? `${model} · ${trim}` : model;
  const promotionName = singleLine(payload.promotionName) ?? 'ưu đãi đang áp dụng';
  const promotionCode = singleLine(payload.promotionCode);
  const endsAt = shortDateValue(payload.endsAt);
  return finish({
    subject: `Ưu đãi cho ${subjectName} trong giỏ hàng của bạn`,
    preheader: `${subjectName} trong giỏ hàng đang được giảm giá: ${promotionName}.`,
    eyebrow: 'Giỏ hàng',
    title: 'Xe trong giỏ hàng của bạn đang được giảm giá',
    intro: 'Mẫu xe bạn đã thêm vào giỏ hàng đang có chương trình ưu đãi. Xem chi tiết và giữ chỗ trước khi ưu đãi kết thúc.',
    lines: [
      ...line('Mẫu xe', model),
      ...line('Phiên bản', trim),
      ...line('Chương trình', promotionName),
      ...line('Mã ưu đãi', promotionCode),
      ...line('Mức giảm', moneyValue(payload.discountVnd)),
      ...line('Giá sau giảm', moneyValue(payload.finalPrice)),
      ...line('Ưu đãi đến hết', endsAt),
    ],
    href: storefrontUrl(payload.href, `${SITE_BASE_URL}/cart`),
    cta: 'Xem giỏ hàng',
    footerNote: 'Bạn nhận được email này vì đã bật nhận thông báo ưu đãi cho xe trong giỏ hàng. Có thể tắt bất kỳ lúc nào trong trang giỏ hàng hoặc qua liên kết hủy nhận bên dưới.',
    unsubscribe: true,
  });
}

const TEMPLATES: Record<string, (payload: Payload) => RenderedTransactionalEmail> = {
  ORDER_CREATED: orderCreated,
  PAYMENT_SUCCEEDED: depositPaid,
  TEST_DRIVE_BOOKED: testDriveBooked,
  TEST_DRIVE_REMINDER: testDriveReminder,
  SERVICE_BOOKING_BOOKED: serviceBookingBooked,
  PRICE_DROP_ALERT: priceDropAlert,
  CART_DISCOUNT_ALERT: cartDiscountAlert,
  ORDER_CANCELLED: orderCancelled,
  REFUND_REQUESTED: refundRequested,
  REFUND_PROCESSED: refundProcessed,
  REFUND_REJECTED: refundRejected,
  PASSWORD_RESET: passwordReset,
  USER_REGISTERED: userRegistered,
  PROMOTION_OCCASION: promotionOccasion,
};

export function renderTransactionalEmail(type: string, payload: Payload): RenderedTransactionalEmail | null {
  return TEMPLATES[type]?.(payload) ?? null;
}

export function listTransactionalEmailTypes(): string[] {
  return Object.keys(TEMPLATES);
}
