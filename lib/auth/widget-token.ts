/**
 * Scoped, read-only HMAC tokens for the native Android Home Screen Widget.
 *
 * Token format: `<payload>.<signature>`
 *   payload   = base64url(JSON { scope: "widget:read", iat, exp, ver })
 *   signature = base64url(HMAC-SHA256(payload, SESSION_SECRET))
 *
 * Security properties:
 *  - Accepted ONLY by `GET /api/widget/portfolio` (never valid as a web session
 *    cookie and never accepted by state-mutating routes).
 *  - Bound to `ver: getPasswordVersion()` so rotating `APP_PASSWORD` or
 *    `SESSION_SECRET` immediately revokes all issued widget tokens.
 */
import {
  getPasswordVersion,
  signHmacPayload,
  verifyHmacSignature,
} from "@/lib/auth/session";

export const WIDGET_TOKEN_SCOPE = "widget:read";
export const WIDGET_TOKEN_DURATION_SECONDS = 60 * 60 * 24 * 400;

interface WidgetTokenPayload {
  scope: string;
  iat: number;
  exp: number;
  ver: string;
}

export function createWidgetToken(nowMilliseconds: number = Date.now()): string {
  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  const payload: WidgetTokenPayload = {
    scope: WIDGET_TOKEN_SCOPE,
    iat: nowSeconds,
    exp: nowSeconds + WIDGET_TOKEN_DURATION_SECONDS,
    ver: getPasswordVersion(),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = signHmacPayload(encodedPayload).toString("base64url");
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifies either a raw `<payload>.<signature>` token or an HTTP
 * `Authorization: Bearer <token>` header value.
 */
export function verifyWidgetToken(
  tokenOrAuthHeader: string | null | undefined,
  nowMilliseconds: number = Date.now(),
): boolean {
  if (!tokenOrAuthHeader) {
    return false;
  }

  const trimmed = tokenOrAuthHeader.trim();
  const rawToken = /^bearer\s+/i.test(trimmed)
    ? trimmed.replace(/^bearer\s+/i, "").trim()
    : trimmed;

  if (!rawToken) {
    return false;
  }

  const parts = rawToken.split(".");
  if (parts.length !== 2) {
    return false;
  }
  const [encodedPayload, encodedSignature] = parts;
  if (!verifyHmacSignature(encodedPayload, encodedSignature)) {
    return false;
  }

  let payload: WidgetTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return false;
  }

  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  return (
    payload.scope === WIDGET_TOKEN_SCOPE &&
    typeof payload.exp === "number" &&
    payload.exp > nowSeconds &&
    payload.ver === getPasswordVersion()
  );
}
