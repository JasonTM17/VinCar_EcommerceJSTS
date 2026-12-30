/**
 * Minimal vi-VN transactional email templates for the customer lifecycle
 * events already carried by the outbox. Templates render both HTML and plain
 * text; all dynamic values are escaped before entering HTML.
 */

export interface RenderedTransactionalEmail {
  subject: string;
  html: string;
  text: string;
}

type Payload = Record<string, unknown>;

type EmailLine = { label: string; value: string };

type TemplateBody = {
  subject: string;
  title: string;
  intro: string;
  lines: EmailLine[];
  href: string;
  cta: string;
};

const SITE_BASE_URL = 'https://lacviet-ev.vercel.app';
const ACCOUNT_BASE_URL = `${SITE_BASE_URL}/me`;
const LOGIN_URL = `${SITE_BASE_URL}/login`;

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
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

function moneyValue(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') return null;
  const raw = String(value);
  if (!/^\d+$/.test(raw)) return null;
  return `${BigInt(raw).toLocaleString('vi-VN')} ₫`;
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

function renderHtml(template: TemplateBody): string {
  const rows = template.lines
    .map(
      ({ label, value }) => `<tr>
          <td style="padding:8px 16px 8px 0;color:#5b6470;font-size:14px;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>
          <td style="padding:8px 0;color:#17202a;font-size:14px;font-weight:600;">${escapeHtml(value)}</td>
        </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(template.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f3f5f7;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f7;border-collapse:collapse;">
      <tr>
        <td align="center" style="padding:28px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #dde3ea;border-radius:10px;border-collapse:separate;">
            <tr>
              <td style="padding:26px 28px;font-family:Arial,Helvetica,sans-serif;color:#17202a;">
                <div style="font-size:14px;font-weight:700;color:#003f87;letter-spacing:0.02em;">Lạc Việt EV</div>
                <h1 style="margin:18px 0 12px;font-size:22px;line-height:1.35;color:#111827;">${escapeHtml(template.title)}</h1>
                <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#333d49;">${escapeHtml(template.intro)}</p>
                <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px;">
                  ${rows}
                </table>
                <p style="margin:24px 0 0;">
                  <a href="${escapeHtml(template.href)}" style="display:inline-block;background:#003f87;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;line-height:1;padding:12px 18px;border-radius:6px;">${escapeHtml(template.cta)}</a>
                </p>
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
  return `Lạc Việt EV
${template.title}

${template.intro}
${lines ? `\n${lines}\n` : ''}
${template.cta}: ${template.href}
`;
}

function finish(template: TemplateBody): RenderedTransactionalEmail {
  return { subject: template.subject, html: renderHtml(template), text: renderText(template) };
}

function orderCreated(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  const suffix = orderId ? ` ${orderId}` : '';
  return finish({
    subject: `Đơn đặt cọc${suffix} đã được tạo`,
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

function priceDropAlert(payload: Payload): RenderedTransactionalEmail {
  const model = stringValue(payload.model) ?? stringValue(payload.modelSlug);
  const trim = stringValue(payload.trim);
  const oldPrice = moneyValue(payload.old);
  const newPrice = moneyValue(payload.new ?? payload.price);
  const name = [model, trim].filter(Boolean).join(' · ') || 'Mẫu xe bạn theo dõi';
  return finish({
    subject: `${name} vừa giảm giá`,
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
    title: 'Đơn hàng đã được hủy',
    intro: refund
      ? 'Đơn hàng của bạn đã được hủy. Khoản hoàn tiền đang chờ nhân viên xử lý.'
      : 'Đơn hàng của bạn đã được hủy.',
    lines: [
      ...line('Mã đơn hàng', orderId),
      ...line('Khoản hoàn tiền', refund),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function refundRequested(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  return finish({
    subject: `Yêu cầu hoàn tiền${orderId ? ` cho đơn ${orderId}` : ''} đã được ghi nhận`,
    title: 'Yêu cầu hoàn tiền đã được ghi nhận',
    intro: 'Khoản hoàn tiền của bạn đang chờ nhân viên Lạc Việt EV xử lý.',
    lines: [
      ...line('Mã đơn hàng', orderId),
      ...line('Số tiền hoàn', moneyValue(payload.amountVnd)),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function refundProcessed(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  return finish({
    subject: `Đã hoàn tiền${orderId ? ` cho đơn ${orderId}` : ''}`,
    title: 'Đã hoàn tiền',
    intro: 'Khoản hoàn tiền cho đơn hàng của bạn đã được xử lý. Thời gian tiền về tài khoản phụ thuộc vào ngân hàng hoặc nhà cung cấp thanh toán.',
    lines: [
      ...line('Mã đơn hàng', orderId),
      ...line('Số tiền hoàn', moneyValue(payload.amountVnd)),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function refundRejected(payload: Payload): RenderedTransactionalEmail {
  const orderId = orderReference(payload);
  return finish({
    subject: `Yêu cầu hoàn tiền${orderId ? ` cho đơn ${orderId}` : ''} không được duyệt`,
    title: 'Yêu cầu hoàn tiền không được duyệt',
    intro: 'Yêu cầu hoàn tiền cho đơn hàng của bạn không được duyệt. Vui lòng liên hệ đại lý để biết chi tiết.',
    lines: [
      ...line('Mã đơn hàng', orderId),
      ...line('Số tiền yêu cầu', moneyValue(payload.amountVnd)),
    ],
    href: `${ACCOUNT_BASE_URL}?tab=orders`,
    cta: 'Xem đơn hàng',
  });
}

function passwordReset(payload: Payload): RenderedTransactionalEmail {
  const resetUrl = safeHttpUrl(payload.resetUrl);
  return finish({
    subject: 'Đặt lại mật khẩu Lạc Việt ID',
    title: 'Đặt lại mật khẩu',
    intro:
      'Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Liên kết bên dưới có hiệu lực trong 15 phút và chỉ sử dụng được một lần. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.',
    lines: [...line('Thời hạn liên kết', '15 phút')],
    href: resetUrl,
    cta: 'Đặt lại mật khẩu',
  });
}

const TEMPLATES: Record<string, (payload: Payload) => RenderedTransactionalEmail> = {
  ORDER_CREATED: orderCreated,
  PAYMENT_SUCCEEDED: depositPaid,
  TEST_DRIVE_BOOKED: testDriveBooked,
  TEST_DRIVE_REMINDER: testDriveReminder,
  PRICE_DROP_ALERT: priceDropAlert,
  ORDER_CANCELLED: orderCancelled,
  REFUND_REQUESTED: refundRequested,
  REFUND_PROCESSED: refundProcessed,
  REFUND_REJECTED: refundRejected,
  PASSWORD_RESET: passwordReset,
};

export function renderTransactionalEmail(type: string, payload: Payload): RenderedTransactionalEmail | null {
  return TEMPLATES[type]?.(payload) ?? null;
}
