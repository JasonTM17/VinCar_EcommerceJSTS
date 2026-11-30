import { securityHeaders } from './security-headers';


const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

function makeRes() {
  return { setHeader: jest.fn() };
}

function headersOf(res: { setHeader: jest.Mock }): Record<string, string> {
  return Object.fromEntries(res.setHeader.mock.calls.map(([name, value]) => [name as string, value as string]));
}

afterEach(() => {
  if (ORIGINAL_NODE_ENV === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  }
});

describe('securityHeaders', () => {
  it('sets the hardening headers and calls next for a regular path', () => {
    process.env.NODE_ENV = 'development';
    const res = makeRes();
    const next = jest.fn();

    securityHeaders({ path: '/api/v1/vehicles', headers: {} }, res, next);

    const headers = headersOf(res);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(headers['Content-Security-Policy']).toBe("default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    expect(headers['Strict-Transport-Security']).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('skips Content-Security-Policy under /docs but keeps the other headers', () => {
    process.env.NODE_ENV = 'development';
    const res = makeRes();
    const next = jest.fn();

    securityHeaders({ path: '/docs', headers: {} }, res, next);

    const headers = headersOf(res);
    expect(headers['Content-Security-Policy']).toBeUndefined();
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('skips Content-Security-Policy for nested /docs paths too', () => {
    process.env.NODE_ENV = 'development';
    const res = makeRes();
    const next = jest.fn();

    securityHeaders({ path: '/docs/swagger-ui.css', headers: {} }, res, next);

    expect(headersOf(res)['Content-Security-Policy']).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('adds Strict-Transport-Security only in production', () => {
    process.env.NODE_ENV = 'production';
    const prodRes = makeRes();
    const prodNext = jest.fn();

    securityHeaders({ path: '/api/v1/orders', headers: {} }, prodRes, prodNext);

    expect(headersOf(prodRes)['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains');
    expect(prodNext).toHaveBeenCalledTimes(1);

    process.env.NODE_ENV = 'development';
    const devRes = makeRes();
    const devNext = jest.fn();

    securityHeaders({ path: '/api/v1/orders', headers: {} }, devRes, devNext);

    expect(headersOf(devRes)['Strict-Transport-Security']).toBeUndefined();
    expect(devNext).toHaveBeenCalledTimes(1);
  });
});
