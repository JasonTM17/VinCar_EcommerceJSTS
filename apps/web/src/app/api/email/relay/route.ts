import { createTransport } from "nodemailer";
import {
  EMAIL_RELAY_MAX_BODY_CHARS,
  isRelayAuthorized,
  parseEmailRelayPayload,
  relayMessageId,
  smtpFailureResponse,
} from "@/lib/email-relay.ts";

/**
 * Authenticated HTTPS-to-SMTP relay for the Render API outbox.
 *
 * Render free web services block outbound SMTP ports (25/465/587), while the
 * Vercel Node runtime can open port 465. The outbox relay provider posts the
 * fully rendered email here with a bearer secret stored only in server env;
 * this route treats the payload as data, never trusts a client `from`, and
 * sends through Gmail SMTP with an app password. Every response is generic and
 * no recipient, body or credential is logged.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RelaySmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
};

function relayConfig(): RelaySmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim() ?? "";
  const user = process.env.SMTP_USER?.trim() ?? "";
  const pass = process.env.SMTP_PASS?.trim() ?? "";
  const from = process.env.EMAIL_FROM?.trim() ?? "";
  if (!host || !user || !pass || !from) return null;
  const rawPort = process.env.SMTP_PORT?.trim() ?? "";
  const port = rawPort ? Number(rawPort) : 465;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const rawSecure = (process.env.SMTP_SECURE?.trim() ?? "").toLowerCase();
  const secure = rawSecure === "" ? port === 465 : ["true", "1", "yes", "on"].includes(rawSecure);
  return { host, port, secure, user, pass, from };
}

function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export async function POST(request: Request): Promise<Response> {
  if (!isRelayAuthorized(request.headers.get("authorization"), process.env.EMAIL_RELAY_SECRET?.trim() ?? "")) {
    return errorResponse(401, "EMAIL_RELAY_UNAUTHORIZED");
  }
  const config = relayConfig();
  if (!config) return errorResponse(503, "EMAIL_RELAY_NOT_CONFIGURED");

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return errorResponse(400, "EMAIL_RELAY_INVALID");
  }
  if (raw.length > EMAIL_RELAY_MAX_BODY_CHARS) return errorResponse(413, "EMAIL_RELAY_INVALID");

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return errorResponse(400, "EMAIL_RELAY_INVALID");
  }
  const parsed = parseEmailRelayPayload(body);
  if (!parsed.ok) return errorResponse(parsed.status, parsed.error);

  try {
    const transport = createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      requireTLS: !config.secure,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 8_000,
      greetingTimeout: 8_000,
      socketTimeout: 10_000,
      tls: { minVersion: "TLSv1.2" },
    });
    const info = await transport.sendMail({
      from: config.from,
      to: parsed.value.to,
      subject: parsed.value.subject,
      html: parsed.value.html,
      text: parsed.value.text,
      headers: {
        "X-Entity-Ref-ID": parsed.value.idempotencyKey,
        "Message-ID": relayMessageId(parsed.value.idempotencyKey, config.from),
        ...(parsed.value.listUnsubscribeUrl
          ? {
              "List-Unsubscribe": `<${parsed.value.listUnsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            }
          : {}),
      },
    });
    const providerId = info && typeof info.messageId === "string" && info.messageId.length > 0 ? info.messageId : undefined;
    return Response.json({ provider: "smtp", providerId });
  } catch (error) {
    const failure = smtpFailureResponse(error);
    return errorResponse(failure.status, failure.error);
  }
}
