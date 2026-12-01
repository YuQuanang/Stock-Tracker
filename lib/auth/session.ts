/**
 * Persistent sliding session tokens for the single-user gate.
 *
 * A token is `<payload>.<signature>` where:
 *   payload   = base64url(JSON { iat, exp, ver })
 *   signature = base64url(HMAC-SHA256(payload, SESSION_SECRET))
 *
 * `ver` is a fingerprint of the configured password. Changing the password
 * therefore invalidates every existing session automatically.
 *
 * Sessions last 400 days (the RFC 6265bis / Chromium persistent cookie ceiling)
 * and automatically slide forward in `proxy.ts` after 7 days so active users
 * never need to sign in again unless they explicitly sign out or rotate the
 * app password.
 *
 * This file has no database access so it can be used from proxy.ts as well
 * as from route handlers.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";

/** Persistent session lifetime: 400 days (maximum allowed browser cookie Max-Age). */
export const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 400;

/** Slide the 400-day expiry window forward once a token is at least 7 days old. */
export const SESSION_RENEW_AFTER_SECONDS = 60 * 60 * 24 * 7;

const DEVELOPMENT_ONLY_SECRET =
  "folio-development-only-secret-do-not-use-in-production-0123456789";

/**
 * The `__Host-` prefix makes browsers require Secure, Path=/ and no Domain,
 * which stops sibling subdomains from overwriting the cookie. It needs HTTPS,
 * so plain http://localhost development uses an unprefixed name.
 */
export function getSessionCookieName(): string {
  return getEnv().NODE_ENV === "production" ? "__Host-folio_session" : "folio_session";
}

export function getSigningSecret(): string {
  const configured = getEnv().SESSION_SECRET;
  if (configured !== undefined) {
    return configured;
  }
  // env validation already forbids a missing secret in production.
  return DEVELOPMENT_ONLY_SECRET;
}

/** Short fingerprint of the configured password material (never the password). */
export function getPasswordVersion(): string {
  const env = getEnv();
  const material = env.APP_PASSWORD_HASH ?? env.APP_PASSWORD ?? "";
  return createHash("sha256").update(material).digest("hex").slice(0, 16);
}

export function signHmacPayload(payload: string): Buffer {
  return createHmac("sha256", getSigningSecret()).update(payload).digest();
}

export function verifyHmacSignature(
  encodedPayload: string,
  encodedSignature: string,
): boolean {
  const providedSignature = Buffer.from(encodedSignature, "base64url");
  const expectedSignature = signHmacPayload(encodedPayload);
  return (
    providedSignature.length === expectedSignature.length &&
    timingSafeEqual(providedSignature, expectedSignature)
  );
}

interface SessionPayload {
  scope?: string; // absent or "session" (rejects "widget:read" tokens)
  iat?: number; // issued-at, seconds since the Unix epoch
  exp: number; // expiry, seconds since the Unix epoch
  ver: string; // password fingerprint
}

export function createSessionToken(nowMilliseconds: number = Date.now()): string {
  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  const payload: SessionPayload = {
    scope: "session",
    iat: nowSeconds,
    exp: nowSeconds + SESSION_DURATION_SECONDS,
    ver: getPasswordVersion(),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = signHmacPayload(encodedPayload).toString("base64url");
  return `${encodedPayload}.${signature}`;
}

function parseVerifiedSessionPayload(
  token: string | undefined,
  nowMilliseconds: number,
): SessionPayload | null {
  if (token === undefined || token === "") {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [encodedPayload, encodedSignature] = parts;
  if (!verifyHmacSignature(encodedPayload, encodedSignature)) {
    return null;
  }

  let payload: SessionPayload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  // Reject tokens minted for non-session scopes (such as `widget:read`).
  if (payload.scope !== undefined && payload.scope !== "session") {
    return null;
  }

  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  const isNotExpired =
    typeof payload.exp === "number" && payload.exp > nowSeconds;
  const passwordUnchanged = payload.ver === getPasswordVersion();
  if (!isNotExpired || !passwordUnchanged) {
    return null;
  }
  return payload;
}

/** Returns true only for an untampered, unexpired token matching the current password. */
export function verifySessionToken(
  token: string | undefined,
  nowMilliseconds: number = Date.now(),
): boolean {
  return parseVerifiedSessionPayload(token, nowMilliseconds) !== null;
}

/**
 * Returns true when `token` is valid AND at least `SESSION_RENEW_AFTER_SECONDS`
 * have elapsed since it was issued (or fewer than `400 - 7` days remain).
 */
export function shouldRenewSessionToken(
  token: string | undefined,
  nowMilliseconds: number = Date.now(),
): boolean {
  const payload = parseVerifiedSessionPayload(token, nowMilliseconds);
  if (payload === null) {
    return false;
  }
  const nowSeconds = Math.floor(nowMilliseconds / 1000);
  const remainingSeconds = payload.exp - nowSeconds;
  return remainingSeconds <= SESSION_DURATION_SECONDS - SESSION_RENEW_AFTER_SECONDS;
}

/** Cookie attributes shared by login (set), sliding renewal, and logout (clear). */
export function getSessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: getEnv().NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
