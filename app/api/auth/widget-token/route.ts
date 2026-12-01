import { NextResponse } from "next/server";
import { createWidgetToken } from "@/lib/auth/widget-token";

/**
 * Issues a scoped `widget:read` Bearer token to the already-authenticated
 * Capacitor Android app (`proxy.ts` enforces a valid session cookie on this
 * endpoint before the handler runs).
 */
export async function POST() {
  const token = createWidgetToken();
  return NextResponse.json(
    { token },
    {
      headers: {
        "Cache-Control": "no-store, private",
      },
    },
  );
}
