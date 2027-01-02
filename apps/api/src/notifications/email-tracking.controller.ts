import { Controller, Get, Param, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { verifyTrackingToken, verifyUnsubscribeToken } from '@autonova/outbox';
import { PrismaService } from '../prisma/prisma.service';

const TRACKING_PIXEL_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const DEFAULT_STOREFRONT_ORIGINS = ['https://lacviet-ev.vercel.app'];
const MIN_SECRET_LENGTH = 16;

type MinimalResponse = {
  status(code: number): MinimalResponse;
  type(value: string): MinimalResponse;
  setHeader(name: string, value: string): void;
  send(body: Buffer | string): void;
  redirect(status: number, url: string): void;
  json(body: unknown): void;
};

function trackingSecret(): string | null {
  const secret = process.env.EMAIL_TRACKING_SECRET?.trim() ?? '';
  return secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

function allowedStorefrontOrigins(): Set<string> {
  const origins = new Set(DEFAULT_STOREFRONT_ORIGINS);
  for (const raw of (process.env.WEB_ORIGIN ?? '').split(',')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed configuration entries; defaults still apply.
    }
  }
  return origins;
}

function isAllowedRedirect(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return allowedStorefrontOrigins().has(parsed.origin);
  } catch {
    return false;
  }
}

/** First configured storefront origin (WEB_ORIGIN) or the documented production default. */
function storefrontOrigin(): string {
  for (const raw of (process.env.WEB_ORIGIN ?? '').split(',')) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      return new URL(trimmed).origin;
    } catch {
      // Ignore malformed entries and fall through to the next/default origin.
    }
  }
  return DEFAULT_STOREFRONT_ORIGINS[0];
}

// The API CSP (default-src 'self') blocks inline styles, so these plain
// server-rendered pages intentionally carry no style attributes or scripts.
function unsubscribedHtml(): string {
  const origin = storefrontOrigin();
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Đã hủy nhận email khuyến mãi</title></head>
<body>
<main>
<h1>Đã hủy nhận email khuyến mãi</h1>
<p>Bạn sẽ không còn nhận email ưu đãi, khuyến mãi dịp đặc biệt từ Lạc Việt EV. Email giao dịch về đơn hàng và lịch hẹn vẫn được gửi.</p>
<p><a href="${origin}">Về trang chủ Lạc Việt EV</a></p>
</main></body></html>`;
}

function invalidHtml(): string {
  const origin = storefrontOrigin();
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Liên kết không hợp lệ</title></head><body><h1>Liên kết hủy nhận không hợp lệ hoặc đã hết hiệu lực</h1><p>Vui lòng mở <a href="${origin}/unsubscribe">trang hủy nhận bản tin</a> để thao tác lại.</p></body></html>`;
}

/**
 * Public first-party email endpoints: open pixel, click redirect and signed
 * one-click unsubscribe. Responses are generic and never expose whether an
 * email address exists; signed tokens are verified in constant time.
 */
@Controller('emails')
@Throttle({ default: { limit: 300, ttl: 60_000 } })
export class EmailTrackingController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('open/:token')
  async open(@Param('token') token: string, @Res() res: MinimalResponse) {
    const secret = trackingSecret();
    if (secret) {
      const verified = verifyTrackingToken(token, secret);
      if (verified && verified.kind === 'open') {
        await this.prisma.emailEngagementEvent
          .create({
            data: { eventId: verified.eventId, eventType: verified.eventType, kind: 'OPEN' },
          })
          .catch(() => undefined);
      }
    }
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Content-Type', 'image/gif');
    res.send(TRACKING_PIXEL_GIF);
  }

  @Get('click/:token')
  async click(@Param('token') token: string, @Res() res: MinimalResponse) {
    const secret = trackingSecret();
    const verified = secret ? verifyTrackingToken(token, secret) : null;
    if (!verified || verified.kind !== 'click' || !verified.targetUrl || !isAllowedRedirect(verified.targetUrl)) {
      res.status(404).type('text/plain; charset=utf-8').send('Not found');
      return;
    }
    await this.prisma.emailEngagementEvent
      .create({
        data: {
          eventId: verified.eventId,
          eventType: verified.eventType,
          kind: 'CLICK',
          targetUrl: verified.targetUrl,
        },
      })
      .catch(() => undefined);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.redirect(302, verified.targetUrl);
  }

  @Get('unsubscribe/:token')
  async unsubscribePage(@Param('token') token: string, @Res() res: MinimalResponse) {
    const secret = trackingSecret();
    const verified = secret ? verifyUnsubscribeToken(token, secret) : null;
    if (!verified) {
      res.status(400).type('text/html; charset=utf-8').send(invalidHtml());
      return;
    }
    await this.applyUnsubscribe(verified.userId);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(200).type('text/html; charset=utf-8').send(unsubscribedHtml());
  }

  @Post('unsubscribe/:token')
  async unsubscribeOneClick(@Param('token') token: string, @Res() res: MinimalResponse) {
    const secret = trackingSecret();
    const verified = secret ? verifyUnsubscribeToken(token, secret) : null;
    if (!verified) {
      res.status(400).json({ error: 'EMAIL_UNSUBSCRIBE_INVALID' });
      return;
    }
    await this.applyUnsubscribe(verified.userId);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.status(200).json({ ok: true });
  }

  private async applyUnsubscribe(userId: string): Promise<void> {
    try {
      const owner = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, marketingEmail: true, cartDealEmail: true },
      });
      if (!owner) return;
      if (owner.marketingEmail || owner.cartDealEmail) {
        await this.prisma.user.updateMany({
          where: {
            id: userId,
            OR: [{ marketingEmail: true }, { cartDealEmail: true }],
          },
          data: { marketingEmail: false, cartDealEmail: false },
        });
      }
      if (owner.email) {
        await this.prisma.newsletterSubscriber.updateMany({
          where: { email: owner.email.trim().toLowerCase(), status: 'SUBSCRIBED' },
          data: { status: 'UNSUBSCRIBED' },
        });
      }
    } catch {
      // Never leak database details or flip the success response into an oracle.
    }
  }
}
