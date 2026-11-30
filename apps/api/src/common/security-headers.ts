/**
 * Plain express-style middleware that sets hardening headers on every
 * response. Structural request/response types are used so this module
 * stays independent of the HTTP adapter's typings.
 *
 * The Content-Security-Policy is skipped under /docs because Swagger UI
 * needs inline scripts and styles to render.
 */

export interface SecurityHeadersRequest {
  path: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface SecurityHeadersResponse {
  setHeader(name: string, value: string): unknown;
}

export type SecurityHeadersNext = () => void;

const CONTENT_SECURITY_POLICY = "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

const SWAGGER_PATH_PREFIX = '/docs';

export function securityHeaders(req: SecurityHeadersRequest, res: SecurityHeadersResponse, next: SecurityHeadersNext): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (!req.path.startsWith(SWAGGER_PATH_PREFIX)) {
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  }

  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}
