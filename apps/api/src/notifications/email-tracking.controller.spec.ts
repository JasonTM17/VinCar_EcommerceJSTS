import {
  createClickTrackingToken,
  createOpenTrackingToken,
  createUnsubscribeToken,
} from '@autonova/outbox';
import { PrismaService } from '../prisma/prisma.service';
import { EmailTrackingController } from './email-tracking.controller';

const SECRET = 'tracking-secret-at-least-16-chars';

function fakeRes() {
  const res = {
    statusCode: 200,
    contentType: '',
    body: null as Buffer | string | null,
    redirectedTo: null as string | null,
    headers: {} as Record<string, string>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    type(value: string) {
      res.contentType = value;
      return res;
    },
    setHeader(name: string, value: string) {
      res.headers[name.toLowerCase()] = value;
    },
    send(body: Buffer | string) {
      res.body = body;
    },
    redirect(status: number, url: string) {
      res.statusCode = status;
      res.redirectedTo = url;
    },
    json(body: unknown) {
      res.body = JSON.stringify(body);
    },
  };
  return res;
}

function makeController() {
  const create = jest.fn().mockResolvedValue({});
  const findUnique = jest.fn();
  const userUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
  const newsletterUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    emailEngagementEvent: { create },
    user: { findUnique, updateMany: userUpdateMany },
    newsletterSubscriber: { updateMany: newsletterUpdateMany },
  } as unknown as PrismaService;
  return { controller: new EmailTrackingController(prisma), create, findUnique, userUpdateMany, newsletterUpdateMany };
}

describe('EmailTrackingController', () => {
  const originalSecret = process.env.EMAIL_TRACKING_SECRET;
  beforeEach(() => {
    process.env.EMAIL_TRACKING_SECRET = SECRET;
  });
  afterAll(() => {
    if (originalSecret === undefined) delete process.env.EMAIL_TRACKING_SECRET;
    else process.env.EMAIL_TRACKING_SECRET = originalSecret;
  });

  it('records valid opens and always returns a non-cacheable tracking GIF', async () => {
    const { controller, create } = makeController();
    const res = fakeRes();
    const token = createOpenTrackingToken('event-1', 'PROMOTION_OCCASION', SECRET);
    await controller.open(token, res);
    expect(create).toHaveBeenCalledWith({
      data: { eventId: 'event-1', eventType: 'PROMOTION_OCCASION', kind: 'OPEN' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/gif');
    expect(res.headers['cache-control']).toContain('no-store');
    expect(Buffer.isBuffer(res.body)).toBe(true);

    const invalid = fakeRes();
    const second = makeController();
    await second.controller.open('invalid-token', invalid);
    expect(second.create).not.toHaveBeenCalled();
    expect(invalid.headers['content-type']).toBe('image/gif');
  });

  it('records allowed storefront clicks and rejects tampered or foreign redirect targets', async () => {
    const { controller, create } = makeController();
    const target = 'https://lacviet-ev.vercel.app/vehicles?utm_source=email&utm_medium=occasion';
    const res = fakeRes();
    await controller.click(createClickTrackingToken('event-1', 'PROMOTION_OCCASION', target, SECRET), res);
    expect(create).toHaveBeenCalledWith({
      data: { eventId: 'event-1', eventType: 'PROMOTION_OCCASION', kind: 'CLICK', targetUrl: target },
    });
    expect(res.statusCode).toBe(302);
    expect(res.redirectedTo).toBe(target);

    const evilRes = fakeRes();
    await controller.click(
      createClickTrackingToken('event-1', 'PROMOTION_OCCASION', 'https://evil.example/phish', SECRET),
      evilRes,
    );
    expect(evilRes.statusCode).toBe(404);
    expect(evilRes.redirectedTo).toBeNull();

    const invalidRes = fakeRes();
    await controller.click('tampered', invalidRes);
    expect(invalidRes.statusCode).toBe(404);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('honors signed one-click unsubscribe on GET and POST, clearing marketing consent and newsletter status', async () => {
    const { controller, findUnique, userUpdateMany, newsletterUpdateMany } = makeController();
    findUnique.mockResolvedValue({ email: 'Customer@Example.com', marketingEmail: true, cartDealEmail: true });
    const token = createUnsubscribeToken('user-1', SECRET);

    const getRes = fakeRes();
    await controller.unsubscribePage(token, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.contentType).toContain('text/html');
    expect(userUpdateMany).toHaveBeenCalledWith({
      where: { id: 'user-1', OR: [{ marketingEmail: true }, { cartDealEmail: true }] },
      data: { marketingEmail: false, cartDealEmail: false },
    });
    expect(newsletterUpdateMany).toHaveBeenCalledWith({
      where: { email: 'customer@example.com', status: 'SUBSCRIBED' },
      data: { status: 'UNSUBSCRIBED' },
    });

    userUpdateMany.mockClear();
    newsletterUpdateMany.mockClear();
    const postRes = fakeRes();
    await controller.unsubscribeOneClick(token, postRes);
    expect(postRes.statusCode).toBe(200);
    expect(postRes.body).toBe(JSON.stringify({ ok: true }));
    expect(userUpdateMany).toHaveBeenCalledTimes(1);

    const originalWebOrigin = process.env.WEB_ORIGIN;
    try {
      delete process.env.WEB_ORIGIN;
      const badGet = fakeRes();
      await controller.unsubscribePage('bad-token', badGet);
      expect(badGet.statusCode).toBe(400);
      expect(String(badGet.body)).toContain('https://lacviet-ev.vercel.app/unsubscribe');

      process.env.WEB_ORIGIN = 'https://showroom.example.vn, https://second.example.vn';
      const customGet = fakeRes();
      await controller.unsubscribePage(token, customGet);
      expect(String(customGet.body)).toContain('href="https://showroom.example.vn"');
      expect(String(customGet.body)).not.toContain('lacviet-ev.vercel.app');
      const customBad = fakeRes();
      await controller.unsubscribePage('bad-token', customBad);
      expect(String(customBad.body)).toContain('href="https://showroom.example.vn/unsubscribe"');
    } finally {
      if (originalWebOrigin === undefined) delete process.env.WEB_ORIGIN;
      else process.env.WEB_ORIGIN = originalWebOrigin;
    }
    const badPost = fakeRes();
    await controller.unsubscribeOneClick('bad-token', badPost);
    expect(badPost.statusCode).toBe(400);
    expect(badPost.body).toContain('EMAIL_UNSUBSCRIBE_INVALID');
  });

  it('fails closed when EMAIL_TRACKING_SECRET is not configured', async () => {
    delete process.env.EMAIL_TRACKING_SECRET;
    const { controller, create, userUpdateMany } = makeController();
    const token = createOpenTrackingToken('event-1', 'PROMOTION_OCCASION', SECRET);
    const res = fakeRes();
    await controller.open(token, res);
    expect(create).not.toHaveBeenCalled();
    const unsub = fakeRes();
    await controller.unsubscribeOneClick(createUnsubscribeToken('u1', SECRET), unsub);
    expect(unsub.statusCode).toBe(400);
    expect(userUpdateMany).not.toHaveBeenCalled();
  });
});
